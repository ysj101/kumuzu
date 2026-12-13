// ブラウザ内の AWS の配布物を public/browser-aws/<配布物の版>/ に揃える。
// 一覧（src/browserAws/distribution/manifest.json）のハッシュと合うものは取り直さない。
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../../src/browserAws/distribution/manifestSchema.ts";

const DOWNLOAD_TIMEOUT_MS = 120_000;

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const manifest = distributionManifestSchema.parse(manifestJson);
const publicDirectory = path.join(repositoryRoot, "public", "browser-aws");
const outputDirectory = path.join(publicDirectory, manifest.distributionVersion);
const pyodideDirectory = path.join(repositoryRoot, "node_modules", "pyodide");
const lockSource = path.join(
  repositoryRoot,
  "src",
  "browserAws",
  "distribution",
  "pyodide-lock.json",
);

const sha256Of = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const readIfPresent = (filePath: string): Promise<Uint8Array | undefined> =>
  readFile(filePath).catch(() => undefined);

const alreadyVendored = async (fileName: string, sha256: string): Promise<boolean> => {
  const bytes = await readIfPresent(path.join(outputDirectory, fileName));
  return bytes !== undefined && sha256Of(bytes) === sha256;
};

const verified = (bytes: Uint8Array, sha256: string, origin: string): Uint8Array => {
  const actual = sha256Of(bytes);
  if (actual !== sha256) {
    throw new Error(`${origin} のハッシュが一覧と違います（期待 ${sha256}、実際 ${actual}）`);
  }
  return bytes;
};

const download = async (url: string): Promise<Uint8Array> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`${url} の取得が ${response.status} で失敗しました`);
  }
  return new Uint8Array(await response.arrayBuffer());
};

const vendorFile = async (
  fileName: string,
  sha256: string,
  obtain: () => Promise<Uint8Array>,
  origin: string,
): Promise<"kept" | "written"> => {
  if (await alreadyVendored(fileName, sha256)) {
    return "kept";
  }
  await writeFile(path.join(outputDirectory, fileName), verified(await obtain(), sha256, origin));
  return "written";
};

// 古い版の配布物は、配る対象から外す
const removeOtherVersions = async (): Promise<string[]> => {
  const entries = await readdir(publicDirectory, { withFileTypes: true });
  const stale = entries
    .filter((entry) => entry.isDirectory() && entry.name !== manifest.distributionVersion)
    .map((entry) => entry.name);
  await Promise.all(
    stale.map((name) => rm(path.join(publicDirectory, name), { recursive: true, force: true })),
  );
  return stale;
};

const vendor = async (): Promise<void> => {
  await mkdir(outputDirectory, { recursive: true });
  const core = manifest.core.map(({ fileName, sha256 }) =>
    vendorFile(
      fileName,
      sha256,
      () => readFile(path.join(pyodideDirectory, fileName)),
      `node_modules/pyodide/${fileName}`,
    ),
  );
  const lock = vendorFile(
    manifest.lockFile.fileName,
    manifest.lockFile.sha256,
    () => readFile(lockSource),
    "src/browserAws/distribution/pyodide-lock.json",
  );
  const packages = manifest.packages.map(({ fileName, sha256, sourceUrl }) =>
    vendorFile(fileName, sha256, () => download(sourceUrl), sourceUrl),
  );
  const outcomes = await Promise.all([...core, lock, ...packages]);
  const stale = await removeOtherVersions();
  const written = outcomes.filter((outcome) => outcome === "written").length;
  console.log(
    `${path.relative(repositoryRoot, outputDirectory)}: ${written} 件を取得、${outcomes.length - written} 件はそのまま` +
      (stale.length > 0 ? `。古い版 ${stale.join(", ")} を外しました` : ""),
  );
};

await vendor();
