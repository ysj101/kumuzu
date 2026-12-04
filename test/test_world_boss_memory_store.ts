import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import { describeWorldBossStoreContract } from "./world_boss_store_contract.ts";

describeWorldBossStoreContract("メモリ内実装", createMemoryWorldBossStore);

test("メモリ内実装: テーブルを用意する前の読み書きは失敗する", async () => {
  const store = createMemoryWorldBossStore();

  await assert.rejects(store.initializeBoss("run-1", 1), /ResourceNotFoundException/);
  await assert.rejects(store.readConfirmed("run-1"), /ResourceNotFoundException/);
  await assert.rejects(store.deleteRun("run-1"), /ResourceNotFoundException/);
  await assert.rejects(store.readBoss("run-1"), /ResourceNotFoundException/);
  await assert.rejects(store.readAttackResult("run-1", "a"), /ResourceNotFoundException/);
});
