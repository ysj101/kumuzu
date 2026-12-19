import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import {
  WORLD_BOSS_RUNS_PATH,
  confirmedStatePathOf,
  confirmedStateResponseSchema,
  endRunPathOf,
  endRunResponseSchema,
  startRunResponseSchema,
  type StartRunResponse,
} from "../src/domain/worldBoss/run.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  UNREACHABLE_REASON,
  UNREACHABLE_WORLD_BOSS_STORE,
} from "./unreachable_world_boss_store.ts";
import { postJson, startedRunId } from "./world_boss_attack_harness.ts";
import {
  FIXED_NOW,
  REFERENCE_SYNC_SNAPSHOT,
  worldBossDependencies,
} from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const appWith = (overrides: Partial<WorldBossDependencies> = {}): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: worldBossDependencies(overrides),
  });

const start = async (app: Hono, initialHp: number): Promise<StartRunResponse> => {
  const response = await postJson(app, WORLD_BOSS_RUNS_PATH, JSON.stringify({ initialHp }));
  assert.equal(response.status, 200);
  return startRunResponseSchema.parse(await response.json());
};

const confirmedHp = async (app: Hono, runId: string): Promise<number> => {
  const response = await app.request(confirmedStatePathOf(runId));
  const read = confirmedStateResponseSchema.parse(await response.json());
  assert.equal(read.status, "read");
  return read.confirmed.boss.confirmedHp;
};

test("実行を開始すると、実行ID と保存先の初期状態が返る", async () => {
  const started = await start(appWith(), 3);

  assert.deepEqual(started, {
    status: "started",
    run: {
      runId: "run-1",
      initialHp: 3,
      configuration: REFERENCE_SYNC_SNAPSHOT,
      startedAt: FIXED_NOW,
      declaration: {},
      rerunOfRunId: null,
      endedAt: null,
    },
    confirmed: { boss: { confirmedHp: 3, stateVersion: 0, lastHit: null }, attackResults: [] },
  });
});

test("二つの実行を開始すると、それぞれの確定状態を別々に読める", async () => {
  const app = appWith();
  const first = await startedRunId(app, 3);
  const second = await startedRunId(app, 1);

  assert.notEqual(first, second);
  assert.equal(await confirmedHp(app, first), 3);
  assert.equal(await confirmedHp(app, second), 1);
});

test("実行を終了すると、その実行は読めなくなり、別の実行は読めるまま残る", async () => {
  const app = appWith();
  const first = await startedRunId(app, 3);
  const second = await startedRunId(app, 1);

  const ended = endRunResponseSchema.parse(await (await postJson(app, endRunPathOf(first))).json());
  const again = endRunResponseSchema.parse(await (await postJson(app, endRunPathOf(first))).json());
  const readAfterEnd = await app.request(confirmedStatePathOf(first));

  assert.equal(ended.status, "ended");
  assert.deepEqual(again, ended);
  assert.equal(readAfterEnd.status, 409);
  assert.match(JSON.stringify(await readAfterEnd.json()), /終了しています/);
  assert.equal(await confirmedHp(app, second), 1);
});

test("実行ID に区切りの文字が含まれていても、同じ実行を指せる", async () => {
  const app = appWith({ issueRunId: () => "run/1 あ?#" });
  const runId = await startedRunId(app, 2);

  assert.equal(await confirmedHp(app, runId), 2);
  assert.equal((await postJson(app, endRunPathOf(runId))).status, 200);
});

test("開始の依頼として読めない入力は 400 で拒否し、実行を作らない", async () => {
  const dependencies = worldBossDependencies();
  const app = appWith(dependencies);
  const invalidBodies = [
    "",
    "not json",
    "null",
    "{}",
    "[]",
    JSON.stringify({ initialHp: 0 }),
    JSON.stringify({ initialHp: -1 }),
    JSON.stringify({ initialHp: 1.5 }),
    JSON.stringify({ initialHp: "3" }),
    JSON.stringify({ initialHp: null }),
  ];

  for (const body of invalidBodies) {
    const response = await postJson(app, WORLD_BOSS_RUNS_PATH, body);
    assert.equal(response.status, 400, body);
  }
  assert.deepEqual(dependencies.registry.list(), []);
});

test("知らない実行ID の読出しと終了は 404 を返す", async () => {
  const app = appWith();
  await startedRunId(app, 3);

  const read = await app.request(confirmedStatePathOf("run-unknown"));
  const ended = await postJson(app, endRunPathOf("run-unknown"));

  assert.equal(read.status, 404);
  assert.equal(ended.status, 404);
  assert.match(JSON.stringify(await read.json()), /run-unknown/);
});

test("エミュレーターに届かない開始は、接続失敗と起動方法を返し、成功の結果を作らない", async () => {
  const unreachable = {
    status: "emulatorUnreachable",
    reason: UNREACHABLE_REASON,
    retryCommand: "pnpm emulator:start",
  };
  const byHealthCheck = appWith({
    checkEmulatorHealth: async () => ({ reachable: false, reason: UNREACHABLE_REASON }),
  });
  const byStore = appWith({ store: UNREACHABLE_WORLD_BOSS_STORE });

  assert.deepEqual(await start(byHealthCheck, 3), unreachable);
  assert.deepEqual(await start(byStore, 3), unreachable);
  assert.equal((await byStore.request(confirmedStatePathOf("run-1"))).status, 404);
});
