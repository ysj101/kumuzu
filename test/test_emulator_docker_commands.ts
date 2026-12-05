import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildImageArgs,
  listExistingContainerArgs,
  listRunningContainerArgs,
  rpmArchitecture,
  runContainerArgs,
  runningVersionArgs,
} from "../src/emulator/dockerCommands.ts";

test("rpmArchitecture は Node.js の arch を配布パッケージの名前に直す", () => {
  assert.equal(rpmArchitecture("arm64"), "aarch64");
  assert.equal(rpmArchitecture("x64"), "x86_64");
});

test("rpmArchitecture は配布の無い arch を拒否する", () => {
  assert.throws(() => rpmArchitecture("ia32"), /ia32/);
  assert.throws(() => rpmArchitecture(""), /アーキテクチャ/);
  assert.throws(() => rpmArchitecture("toString"), /toString/);
});

test("buildImageArgs は arch をビルド引数として渡す", () => {
  const args = buildImageArgs("arm64", "/repo/src/emulator");

  assert.ok(args.includes("RPM_ARCHITECTURE=aarch64"));
  assert.equal(args.at(-1), "/repo/src/emulator");
});

test("runContainerArgs はループバックにだけ公開し、利用統計を切る", () => {
  const args = runContainerArgs("/repo/.kumuzu/emulator", undefined);

  assert.ok(args.includes("127.0.0.1:9297:9297"));
  assert.ok(args.includes("EMULATOR_TELEMETRY=off"));
  assert.ok(args.includes("/repo/.kumuzu/emulator:/home/emulator/.aws/emulator"));
  assert.ok(!args.includes("--user"));
});

test("runContainerArgs はホストの利用者が渡されたときだけ --user を付ける", () => {
  const args = runContainerArgs("/state", { uid: 1001, gid: 1002 });

  assert.equal(args[args.indexOf("--user") + 1], "1001:1002");
  assert.ok(
    args.indexOf("--user") < args.indexOf("kumuzu-aws-emulator", args.indexOf("--name") + 2),
  );
});

test("エミュレーター自身への引数はイメージ名の後ろに置く", () => {
  const args = runContainerArgs("/state", undefined);
  const imageIndex = args.lastIndexOf("kumuzu-aws-emulator");

  assert.deepEqual(args.slice(imageIndex + 1), ["--port", "9297"]);
});

test("listExistingContainerArgs は、起動中だけを数える引数に、止めたあと片付け中のコンテナも含める指定を足す", () => {
  assert.deepEqual(
    listExistingContainerArgs().filter((arg) => arg !== "--all"),
    listRunningContainerArgs(),
  );
  assert.ok(listExistingContainerArgs().includes("--all"));
  assert.ok(listExistingContainerArgs("another").includes("name=^another$"));
});

test("runningVersionArgs は、起動中のコンテナの中で版を表示させる", () => {
  assert.deepEqual(runningVersionArgs(), ["exec", "kumuzu-aws-emulator", "aws-emulator", "-v"]);
  assert.deepEqual(runningVersionArgs("another").slice(0, 2), ["exec", "another"]);
});
