import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
const ready = () => {
  if (!existsSync(".kumuzu/wasm.sha256")) return false;
  const digest = readFileSync(".kumuzu/wasm.sha256", "utf8").trim();
  const file = "public/browser-aws/" + digest + ".wasm";
  return (
    /^[0-9a-f]{64}$/.test(digest) &&
    existsSync(file) &&
    existsSync("public/browser-aws/wasm-licenses.txt") &&
    createHash("sha256").update(readFileSync(file)).digest("hex") === digest
  );
};
if (!ready()) execFileSync("pnpm", ["wasm:build"], { stdio: "inherit" });
if (!ready()) throw new Error("AWS Emulator WASM の検証に失敗しました");
