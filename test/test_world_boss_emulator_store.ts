import assert from "node:assert/strict";
import { test } from "node:test";
import { emulatorFiles } from "../src/emulator/location.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import { createEmulatorWorldBossStore } from "../src/runner/worldBoss/emulatorWorldBossStore.ts";

const FILES_OF_STOPPED_EMULATOR = emulatorFiles("/nonexistent/kumuzu-repository");

test("エミュレーターに届かないときの保存先の操作は、起動方法を含む専用のエラーで失敗する", async () => {
  const store = createEmulatorWorldBossStore({
    files: FILES_OF_STOPPED_EMULATOR,
    checkHealth: async () => ({ reachable: false, reason: "接続を拒否されました" }),
  });

  await assert.rejects(store.ensureTable(), (error) => {
    assert.ok(error instanceof EmulatorUnreachableError);
    assert.equal(error.reason, "接続を拒否されました");
    assert.match(error.message, /pnpm emulator:start/);
    return true;
  });
  await assert.rejects(store.initializeBoss("run-1", 1), EmulatorUnreachableError);
  await assert.rejects(store.readConfirmed("run-1"), EmulatorUnreachableError);
  await assert.rejects(store.deleteRun("run-1"), EmulatorUnreachableError);
  await assert.rejects(store.readBoss("run-1"), EmulatorUnreachableError);
  await assert.rejects(store.readAttackResult("run-1", "attack-1"), EmulatorUnreachableError);
  await assert.rejects(
    store.commitVerdict("run-1", {
      outcome: "rejectedAfterDefeat",
      judgedStateVersion: 1,
      result: {
        attackId: "attack-1",
        playerId: "aoi",
        damage: 1,
        outcome: "rejectedAfterDefeat",
        confirmedHp: 0,
        stateVersion: 1,
        decisiveAttackId: "attack-2",
      },
    }),
    EmulatorUnreachableError,
  );
});

test("エミュレーターが応答しているときの保存先の失敗は、元のエラーのまま返す", async () => {
  const store = createEmulatorWorldBossStore({
    files: FILES_OF_STOPPED_EMULATOR,
    checkHealth: async () => ({ reachable: true }),
  });

  await assert.rejects(store.readConfirmed("run-1"), (error) => {
    assert.ok(!(error instanceof EmulatorUnreachableError));
    return true;
  });
});
