import assert from "node:assert/strict";
import { test } from "node:test";
import type { StartRunResponse, WorldBossRun } from "../src/domain/worldBoss/run.ts";
import {
  endRun,
  readRunState,
  startRun,
  type WorldBossDependencies,
} from "../src/runner/worldBoss/runManager.ts";
import { createWorldBossRunRegistry } from "../src/runner/worldBoss/runRegistry.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import {
  FIXED_NOW,
  REFERENCE_SYNC_SNAPSHOT,
  worldBossDependencies,
} from "./world_boss_run_harness.ts";

const UNREACHABLE = {
  status: "emulatorUnreachable",
  reason: UNREACHABLE_REASON,
  retryCommand: "pnpm emulator:start",
};

const startedRun = async (
  dependencies: WorldBossDependencies,
  initialHp: number,
): Promise<WorldBossRun> => {
  const response: StartRunResponse = await startRun(dependencies, { initialHp });
  assert.equal(response.status, "started");
  return response.run;
};

const confirmedHpOf = async (
  dependencies: WorldBossDependencies,
  runId: string,
): Promise<number> => {
  const response = await readRunState(dependencies, runId);
  assert.equal(response.status, "read");
  return response.confirmed.boss.confirmedHp;
};

const registeredRun = (runId: string): WorldBossRun => ({
  runId,
  initialHp: 3,
  configuration: REFERENCE_SYNC_SNAPSHOT,
  startedAt: FIXED_NOW,
  declaration: {},
  rerunOfRunId: null,
  endedAt: null,
});

const withRegisteredRun = (store: WorldBossStore, runId: string): WorldBossDependencies => {
  const registry = createWorldBossRunRegistry();
  registry.add(registeredRun(runId));
  return worldBossDependencies({ store, registry });
};

test("実行の開始は、発行元の実行ID と時計を使い、保存先から読んだ初期状態を返す", async () => {
  const dependencies = worldBossDependencies({ issueRunId: () => "run-injected" });

  const response = await startRun(dependencies, { initialHp: 3 });

  const run = registeredRun("run-injected");
  assert.deepEqual(response, {
    status: "started",
    run,
    confirmed: { boss: { confirmedHp: 3, stateVersion: 0, lastHit: null }, attackResults: [] },
  });
  assert.deepEqual(dependencies.registry.list(), [run]);
  assert.deepEqual(await dependencies.store.readConfirmed("run-injected"), {
    boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
});

test("二つの実行の HP は分かれていて、一方の終了はもう一方に現れない", async () => {
  const dependencies = worldBossDependencies();
  const first = await startedRun(dependencies, 3);
  const second = await startedRun(dependencies, 1);

  assert.notEqual(first.runId, second.runId);
  assert.equal(await confirmedHpOf(dependencies, first.runId), 3);
  assert.equal(await confirmedHpOf(dependencies, second.runId), 1);

  const ended = await endRun(dependencies, first.runId);

  assert.deepEqual(ended, { status: "ended", run: { ...first, endedAt: FIXED_NOW } });
  assert.equal(await dependencies.store.readConfirmed(first.runId), undefined);
  assert.equal(await confirmedHpOf(dependencies, second.runId), 1);
  assert.deepEqual(
    dependencies.registry.list().map((run) => [run.runId, run.endedAt]),
    [
      [first.runId, FIXED_NOW],
      [second.runId, null],
    ],
  );
});

test("接続確認に失敗した開始は、理由と起動方法を返し、実行を作らない", async () => {
  const issued: string[] = [];
  const dependencies = worldBossDependencies({
    checkEmulatorHealth: async () => ({ reachable: false, reason: UNREACHABLE_REASON }),
    issueRunId: () => {
      issued.push("run-never");
      return "run-never";
    },
  });

  assert.deepEqual(await startRun(dependencies, { initialHp: 3 }), UNREACHABLE);
  assert.deepEqual(issued, []);
  assert.deepEqual(dependencies.registry.list(), []);
});

test("保存先に届かない開始は、接続失敗を返し、実行を作らない", async () => {
  const dependencies = worldBossDependencies({ store: UNREACHABLE_WORLD_BOSS_STORE });

  assert.deepEqual(await startRun(dependencies, { initialHp: 3 }), UNREACHABLE);
  assert.deepEqual(dependencies.registry.list(), []);
});

test("保存先の失敗で始められなかった実行は、実行ID を含む理由を返し、一覧に入れない", async () => {
  const store: WorldBossStore = {
    ...createMemoryWorldBossStore(),
    initializeBoss: async () => {
      throw new Error("書き込めません");
    },
  };
  const dependencies = worldBossDependencies({ store });

  const response = await startRun(dependencies, { initialHp: 3 });

  assert.equal(response.status, "failed");
  assert.match(response.reason, /run-1.*開始.*書き込めません/);
  assert.deepEqual(dependencies.registry.list(), []);
});

test("初期化のあとで状態を読み出せなければ、開始を成功にしない", async () => {
  const store: WorldBossStore = {
    ...createMemoryWorldBossStore(),
    readConfirmed: async () => undefined,
  };
  const dependencies = worldBossDependencies({ store });

  const response = await startRun(dependencies, { initialHp: 3 });

  assert.equal(response.status, "failed");
  assert.deepEqual(dependencies.registry.list(), []);
});

test("発行元が同じ実行ID を繰り返しても、先の実行の状態を上書きしない", async () => {
  const dependencies = worldBossDependencies({ issueRunId: () => "run-same" });
  await startedRun(dependencies, 3);

  const repeated = await startRun(dependencies, { initialHp: 1 });
  await endRun(dependencies, "run-same");
  const afterEnd = await startRun(dependencies, { initialHp: 1 });

  assert.equal(repeated.status, "failed");
  assert.equal(afterEnd.status, "failed");
  assert.equal(dependencies.registry.list().length, 1);
  assert.equal(await dependencies.store.readConfirmed("run-same"), undefined);
});

test("知らない実行ID と終了済みの実行は、確定状態を読まずに区別して返す", async () => {
  const dependencies = worldBossDependencies();
  const run = await startedRun(dependencies, 3);
  await endRun(dependencies, run.runId);

  assert.deepEqual(await readRunState(dependencies, "run-unknown"), {
    status: "unknownRun",
    runId: "run-unknown",
  });
  assert.deepEqual(await readRunState(dependencies, ""), { status: "unknownRun", runId: "" });
  assert.deepEqual(await readRunState(dependencies, run.runId), {
    status: "runEnded",
    run: { ...run, endedAt: FIXED_NOW },
  });
  assert.deepEqual(await endRun(dependencies, "run-unknown"), {
    status: "unknownRun",
    runId: "run-unknown",
  });
});

test("保存先に届かない読出しと終了は、接続失敗を返し、実行を終了済みにしない", async () => {
  const dependencies = withRegisteredRun(UNREACHABLE_WORLD_BOSS_STORE, "run-1");

  assert.deepEqual(await readRunState(dependencies, "run-1"), UNREACHABLE);
  assert.deepEqual(await endRun(dependencies, "run-1"), UNREACHABLE);
  assert.deepEqual(dependencies.registry.find("run-1"), registeredRun("run-1"));
});

test("保存先から状態が消えた実行の読出しは、失敗として返す", async () => {
  const emptyStore = createMemoryWorldBossStore();
  await emptyStore.ensureTable();
  const dependencies = withRegisteredRun(emptyStore, "run-1");

  const response = await readRunState(dependencies, "run-1");

  assert.equal(response.status, "failed");
  assert.match(response.reason, /run-1.*読出し/);
});

test("終了は繰り返しても同じ結果を返し、後始末は一度しか行わない", async () => {
  const deleted: string[] = [];
  const memory = createMemoryWorldBossStore();
  const store: WorldBossStore = {
    ...memory,
    deleteRun: async (runId) => {
      deleted.push(runId);
      await memory.deleteRun(runId);
    },
  };
  const dependencies = worldBossDependencies({ store });
  const run = await startedRun(dependencies, 3);

  const first = await endRun(dependencies, run.runId);
  const second = await endRun(dependencies, run.runId);

  assert.deepEqual(first, second);
  assert.deepEqual(deleted, [run.runId]);
});

test("実行の一覧は、同じ実行ID の登録と、無い実行の終了を拒否する", () => {
  const registry = createWorldBossRunRegistry();
  registry.add(registeredRun("run-1"));

  assert.throws(() => registry.add(registeredRun("run-1")), /run-1/);
  assert.throws(() => registry.markEnded("run-2", FIXED_NOW), /run-2/);
  assert.equal(registry.find("run-2"), undefined);
  assert.deepEqual(registry.list(), [registeredRun("run-1")]);
});
