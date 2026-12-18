import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyRequirements } from "../scripts/browserAws/uv.ts";
import manifestJson from "../src/browserAws/distribution/manifest.json" with { type: "json" };
import { distributionManifestSchema } from "../src/browserAws/distribution/manifestSchema.ts";

const manifest = distributionManifestSchema.parse(manifestJson);
const pins = manifest.packages
  .filter((p) => p.source === "pypi")
  .map((p) => p.name.toLowerCase().replace(/[-_.]+/g, "-") + "==" + p.version);

test("Pyodide 固有の配布物は uv の結果に含まれなくてもよい", () => {
  verifyRequirements(pins, manifest);
});
test("PyPI パッケージの抜けと版の不一致を検出する", () => {
  assert.throws(() => verifyRequirements(pins.slice(1), manifest), /解決結果にない/);
  assert.throws(() => verifyRequirements([...pins, "moto==0.0.0"], manifest), /異なります/);
});
