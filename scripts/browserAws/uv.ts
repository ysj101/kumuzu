import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { PYPI_REQUIREMENTS } from "../../src/browserAws/distribution/requirements.ts";
import type { DistributionManifest } from "../../src/browserAws/distribution/manifestSchema.ts";

const root = path.resolve(import.meta.dirname, "../..");
const key = (name: string) => name.toLowerCase().replace(/[-_.]+/g, "-");

// WebAssembly 用のバイナリと標準ライブラリは Pyodide が解決する。
// cryptography の wheel の cffi 要件は Pyodide のビルド時の依存と異なる。
const native = ["cryptography", "cffi", "pyyaml", "markupsafe", "ssl", "libopenssl"];

export const compileRequirements = (current: DistributionManifest, offline: boolean) => {
  const lock = z
    .object({
      info: z.object({ abi_version: z.literal("2025_0"), python: z.string() }),
      packages: z.record(z.string(), z.object({ version: z.string() })),
    })
    .parse(
      JSON.parse(readFileSync(path.join(root, "node_modules/pyodide/pyodide-lock.json"), "utf8")),
    );
  const dir = mkdtempSync(path.join(tmpdir(), "kumuzu-uv-"));
  try {
    const excludes = path.join(dir, "excludes.txt");
    const constraints = path.join(dir, "constraints.txt");
    writeFileSync(excludes, native.join("\n"));
    const pins = current.packages.flatMap(({ name, source }) => {
      const id = key(name);
      const bundled = lock.packages[id];
      return source === "pyodide" && !native.includes(id) && bundled
        ? [id + "==" + bundled.version]
        : [];
    });
    writeFileSync(constraints, pins.join("\n"));
    const args = [
      "pip",
      "compile",
      "--python-platform",
      "wasm32-pyodide2025",
      "--python-version",
      lock.info.python,
      "--only-binary",
      ":all:",
      "--no-header",
      "--no-annotate",
      "--excludes",
      excludes,
      "-c",
      constraints,
    ];
    if (offline)
      args.push(
        "--offline",
        "--no-index",
        "--find-links",
        path.join(root, "public/browser-aws", current.distributionVersion),
      );
    const output = execFileSync("uv", [...args, "-"], {
      input: PYPI_REQUIREMENTS.join("\n"),
      encoding: "utf8",
    });
    return z
      .array(z.string().regex(/^[a-z0-9-]+==[a-zA-Z0-9.+!_-]+$/))
      .parse(output.trim().split(/\r?\n/));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

export const verifyRequirements = (pins: string[], manifest: DistributionManifest) => {
  const versions = new Set(
    manifest.packages.map(({ name, version }) => key(name) + "==" + version),
  );
  for (const pin of pins) {
    if (!versions.has(pin)) throw new Error("配布物と uv の解決結果が異なります: " + pin);
  }
  for (const { name, version, source } of manifest.packages) {
    if (source === "pypi" && !pins.includes(key(name) + "==" + version))
      throw new Error("uv の解決結果にない PyPI パッケージ: " + name);
  }
};
