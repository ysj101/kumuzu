import assert from "node:assert/strict";
import { test } from "node:test";
import { ResourceNotFoundException } from "@aws-sdk/client-dynamodb";
import { REFERENCE_ASYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { noItemsIfTableMissing } from "../src/runner/worldBoss/missingTable.ts";
import { endRun, readRunState, startRun } from "../src/runner/worldBoss/runManager.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import {
  dependenciesOnSwitchableEmulator,
  freshEmulator,
  STOPPED_EMULATOR,
} from "./world_boss_outage_harness.ts";

const missingTable = (): ResourceNotFoundException =>
  new ResourceNotFoundException({ message: "Requested resource not found", $metadata: {} });

test("テーブルが無いという失敗は、項目なしとして読む", async () => {
  const items = await noItemsIfTableMissing<string>(async () => {
    throw missingTable();
  });

  assert.deepEqual(items, []);
});

test("読めた項目は、空でもそのまま返す", async () => {
  assert.deepEqual(await noItemsIfTableMissing(async () => ["BOSS", "ATTACK#a"]), [
    "BOSS",
    "ATTACK#a",
  ]);
  assert.deepEqual(await noItemsIfTableMissing(async () => []), []);
});

test("テーブルが無い以外の失敗は、項目なしにせず、そのまま失敗させる", async () => {
  const failures: unknown[] = [
    new Error("ResourceNotFoundException"),
    Object.assign(new Error("接続できません"), { name: "ResourceNotFoundException" }),
    "ResourceNotFoundException",
    undefined,
  ];

  for (const failure of failures) {
    await assert.rejects(
      noItemsIfTableMissing(async () => {
        throw failure;
      }),
      (thrown) => thrown === failure,
    );
  }
});

test("メモリ内実装: テーブルを用意する前でも、実行の項目の削除は成功する", async () => {
  const store = createMemoryWorldBossStore();

  await store.deleteRun("run-1");

  await assert.rejects(store.readConfirmed("run-1"), /ResourceNotFoundException/);
});

for (const configuration of [undefined, REFERENCE_ASYNC_CONFIGURATION]) {
  const label = configuration === undefined ? "同期" : "非同期";

  test(`${label}の構成：起動し直した直後でテーブルもキューも無くても、止める前から進行中だった実行を終了できる`, async () => {
    const { dependencies, switchTo } = dependenciesOnSwitchableEmulator();
    const started = await startRun(dependencies, { initialHp: 3, configuration });
    assert.equal(started.status, "started");
    const { runId } = started.run;
    switchTo(STOPPED_EMULATOR);
    switchTo(freshEmulator());

    assert.equal((await readRunState(dependencies, runId)).status, "failed");
    const ended = await endRun(dependencies, runId);

    assert.equal(ended.status, "ended");
    assert.notEqual(dependencies.registry.find(runId)?.endedAt, null);
    assert.equal(dependencies.asyncPath.workerStatusOf(runId), undefined);
  });

  test(`${label}の構成：止まっているあいだの終了は、届かない失敗のままで、実行を終了済みにしない`, async () => {
    const { dependencies, switchTo } = dependenciesOnSwitchableEmulator();
    const started = await startRun(dependencies, { initialHp: 3, configuration });
    assert.equal(started.status, "started");
    switchTo(STOPPED_EMULATOR);

    const ended = await endRun(dependencies, started.run.runId);

    assert.equal(ended.status, "emulatorUnreachable");
    assert.equal(dependencies.registry.find(started.run.runId)?.endedAt, null);
  });
}
