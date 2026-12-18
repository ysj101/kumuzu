// ブラウザ内の AWS が使う Python の配布物を解決し直し、版・ハッシュ・ライセンスを記録する。
// 依存の版を上げるときだけ実行する。結果はコミットし、取得は pnpm browser-aws:vendor が行う。
// 使い方: node scripts/browserAws/resolveDistribution.ts <配布物の版>
import manifestJson from "../../src/browserAws/distribution/manifest.json" with { type: "json" };
import { compileRequirements, verifyRequirements } from "./uv.ts";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadPyodide, version as pyodideVersion } from "pyodide";
import { z } from "zod";
import {
  distributionManifestSchema,
  type DistributionManifest,
} from "../../src/browserAws/distribution/manifestSchema.ts";
import {
  CORE_FILE_NAMES,
  LICENSES_WITHOUT_METADATA,
  PYODIDE_PACKAGES,
} from "../../src/browserAws/distribution/requirements.ts";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");
const distributionDirectory = path.join(repositoryRoot, "src", "browserAws", "distribution");
const pyodideDirectory = path.join(repositoryRoot, "node_modules", "pyodide");
const PYODIDE_CDN = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full/`;
const RESOLVER_ONLY = new Set(["micropip"]);

const lockPackageSchema = z.looseObject({
  name: z.string(),
  version: z.string(),
  file_name: z.string(),
  sha256: z.string(),
  depends: z.array(z.string()),
});
const lockSchema = z.looseObject({
  info: z.looseObject({}),
  packages: z.record(z.string(), lockPackageSchema),
});
const installedSchema = z.array(
  z.object({ name: z.string(), version: z.string(), license: z.string() }),
);

const sha256Of = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

const keyOf = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, "-");

// Node の Pyodide は一度取得したものを手元から読むので、lock の取得先は URL とは限らない
const fileNameOf = (location: string): string => location.split("/").pop() ?? location;
const isFromPypi = (location: string): boolean =>
  location.startsWith("https://files.pythonhosted.org/");

// importlib.metadata から、ライセンス表記（SPDX があればそれ、無ければ分類と本文の先頭）を読む
const INSTALLED_PACKAGES_PY = `
import json, micropip
from importlib.metadata import metadata, PackageNotFoundError

def license_of(name):
    try:
        meta = metadata(name)
    except PackageNotFoundError:
        return "不明"
    expression = meta.get("License-Expression")
    if expression:
        return expression
    classifiers = [c.split(" :: ")[-1] for c in meta.get_all("Classifier") or [] if c.startswith("License ::")]
    if classifiers:
        return ", ".join(classifiers)
    text = (meta.get("License") or "").strip().splitlines()
    return text[0] if text else "不明"

json.dumps([
    {"name": p.name, "version": p.version, "license": license_of(p.name)}
    for p in micropip.list().values()
])
`;

const resolve = async (distributionVersion: string): Promise<void> => {
  const pins = compileRequirements(distributionManifestSchema.parse(manifestJson), false);
  const python = await loadPyodide();
  await python.loadPackage(["micropip", ...PYODIDE_PACKAGES]);
  await python.runPythonAsync(`import micropip\nawait micropip.install(${JSON.stringify(pins)})`);
  const frozen = lockSchema.parse(
    JSON.parse(String(python.runPython("import micropip; micropip.freeze()"))),
  );
  const installed = installedSchema
    .parse(JSON.parse(String(python.runPython(INSTALLED_PACKAGES_PY))))
    .filter(({ name }) => !RESOLVER_ONLY.has(keyOf(name)));
  const kept = new Set(installed.map(({ name }) => keyOf(name)));

  const lockEntries = Object.entries(frozen.packages)
    .filter(([key]) => kept.has(keyOf(key)))
    .map(([key, entry]) => [
      key,
      {
        ...entry,
        file_name: fileNameOf(entry.file_name),
        depends: entry.depends.filter((dependency) => kept.has(keyOf(dependency))),
      },
    ]);
  const lockText = `${JSON.stringify({ info: frozen.info, packages: Object.fromEntries(lockEntries) }, null, 2)}\n`;

  const packages = installed.map(({ name, version, license }) => {
    const entry = frozen.packages[keyOf(name)] ?? frozen.packages[name.toLowerCase()];
    if (entry === undefined) {
      throw new Error(`lock に ${name} がありません`);
    }
    const fromPypi = isFromPypi(entry.file_name);
    return {
      name: entry.name,
      version,
      source: fromPypi ? ("pypi" as const) : ("pyodide" as const),
      fileName: fileNameOf(entry.file_name),
      sourceUrl: fromPypi ? entry.file_name : `${PYODIDE_CDN}${fileNameOf(entry.file_name)}`,
      sha256: entry.sha256,
      license: license === "不明" ? (LICENSES_WITHOUT_METADATA[keyOf(name)] ?? license) : license,
    };
  });

  const core = await Promise.all(
    CORE_FILE_NAMES.map(async (fileName) => ({
      fileName,
      sha256: sha256Of(await readFile(path.join(pyodideDirectory, fileName))),
    })),
  );
  const manifest: DistributionManifest = distributionManifestSchema.parse({
    distributionVersion,
    pyodideVersion,
    core,
    lockFile: { fileName: "pyodide-lock.json", sha256: sha256Of(lockText) },
    packages: packages.sort((a, b) => a.name.localeCompare(b.name)),
  });
  verifyRequirements(pins, manifest);
  await writeFile(path.join(distributionDirectory, "pyodide-lock.json"), lockText);
  await writeFile(
    path.join(distributionDirectory, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  console.log(`${manifest.packages.length} 件を記録しました（配布物の版 ${distributionVersion}）`);
};

const distributionVersion = process.argv[2];
if (distributionVersion === undefined) {
  console.error("使い方: node scripts/browserAws/resolveDistribution.ts <配布物の版>");
  process.exitCode = 1;
} else {
  await resolve(distributionVersion);
}
