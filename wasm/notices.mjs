import process from "node:process";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
const cargo = process.env.CARGO_HOME ?? path.join(homedir(), ".cargo");
const registry = path.join(cargo, "registry", "src");
const roots = readdirSync(registry)
  .filter((n) => n.startsWith("index.crates.io-"))
  .map((n) => path.join(registry, n));
const list = execFileSync(
  "cargo",
  [
    "+1.100.0",
    "tree",
    "--offline",
    "--target",
    "wasm32-wasip1",
    "-p",
    "kumuzu",
    "-e",
    "normal",
    "--prefix",
    "none",
    "--format",
    "{p}|{l}",
  ],
  { encoding: "utf8" },
);
const notices = new Map();
function add(label, file) {
  const body = readFileSync(file, "utf8").trim();
  notices.set(body, [...(notices.get(body) ?? []), label]);
}
add("AWS Emulator", "LICENSE");
add("AWS Emulator Core", "vendor/LICENSE");
add("AWS Emulator Core", "vendor/NOTICE");
const packages = new Set(
  list
    .trim()
    .split("\n")
    .map((line) => line.replace(/ \(\*\)$/, "")),
);
for (const row of packages) {
  if (row.includes(" (/") || row.includes("(proc-macro)")) continue;
  const [id, license] = row.split("|");
  const name = id.replace(" v", "-");
  const folder = roots
    .map((root) => path.join(root, name))
    .find((dir) => statSync(dir, { throwIfNoEntry: false }));
  if (!folder) throw new Error(name);
  const files = readdirSync(folder).filter(
    (n) =>
      /^(licen[cs]e|copying|notice|copyright|unlicense)/i.test(n) &&
      statSync(path.join(folder, n)).isFile(),
  );
  if (!files.length) {
    if (license.includes("Apache-2.0")) add(id, "vendor/LICENSE");
    else
      add(
        id,
        path.join(
          import.meta.dirname,
          "licenses",
          (name === "vsimd-0.8.0" ? "base64-simd-0.8.0" : name) + ".txt",
        ),
      );
  }
  for (const file of files) add(id + " (" + license + ")", path.join(folder, file));
}
const header =
  "AWS Emulator 813af480bf7f16d5418b64e4f5644a74a7da11c5\nhttps://github.com/aws/aws-emulator\nModified for kumuzu: single-threaded WASI, in-memory dispatch, no server, telemetry or JSONata.\n";
writeFileSync(
  "../../public/browser-aws/wasm-licenses.txt",
  header +
    [...notices].map(([body, labels]) => "\n" + labels.join("\n") + "\n\n" + body + "\n").join(""),
);
