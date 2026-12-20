import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { retainPagesAssets } from "../scripts/retainPagesAssets.ts";

const hour = 3600_000;
const assets = (version: string) => [
  ...["index.js", "index.css", "awsWorker.js", "sdkPrivateNetwork.js", "icon.svg"]
    .map((file) => file.replace(".", "-" + version.repeat(8) + "."))
    .map((file) => "assets/" + file),
  "browser-aws/" + version.repeat(64) + ".wasm",
];
async function build(root: string, version: string) {
  const dir = path.join(root, version);
  await mkdir(path.join(dir, "assets"), { recursive: true });
  await mkdir(path.join(dir, "browser-aws"));
  for (const file of [
    ...assets(version),
    "index.html",
    "assets/unhashed.js",
    "assets/shared-12345678.js",
  ])
    await writeFile(path.join(dir, file), version);
  return dir;
}

test("旧版の依存をまとめて残し、連続公開でも最初の引き継ぎから24時間で除外する", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "pages-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = await build(root, "a");
  const b = await build(root, "b");
  const c = await build(root, "c");
  const d = await build(root, "d");
  await retainPagesAssets(b, a, 0);
  assert.equal((await retainPagesAssets(c, b, 23 * hour)).versions, 2);
  for (const file of assets("a")) await access(path.join(c, file));
  for (const file of ["index.html", "assets/unhashed.js", "assets/shared-12345678.js"])
    assert.equal(await readFile(path.join(c, file), "utf8"), "c");
  await retainPagesAssets(d, c, 24 * hour);
  for (const file of assets("a"))
    await assert.rejects(access(path.join(d, file)), { code: "ENOENT" });
  for (const file of [...assets("b"), ...assets("c")]) await access(path.join(d, file));
});
test("容量を超える旧版は部分的にコピーしない", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "pages-limit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const a = await build(root, "a");
  const b = await build(root, "b");
  const c = await build(root, "c");
  await retainPagesAssets(b, a, 0);
  assert.deepEqual(await retainPagesAssets(c, b, hour, 14), { versions: 1, bytes: 13 });
  for (const file of assets("a"))
    await assert.rejects(access(path.join(c, file)), { code: "ENOENT" });
  for (const file of assets("b")) await access(path.join(c, file));
});
