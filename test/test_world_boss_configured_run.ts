import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import { attacksPathOf } from "../src/domain/worldBoss/attackSubmission.ts";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../src/domain/worldBoss/configurationEditing.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import { REFERENCE_SYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  WORLD_BOSS_RUNS_PATH,
  startRunResponseSchema,
  type StartRunResponse,
} from "../src/domain/worldBoss/run.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { receiveAttack } from "../src/runner/worldBoss/attackReception.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { UNREACHABLE_REASON } from "./unreachable_world_boss_store.ts";
import {
  confirmedResultOf,
  postJson,
  readObservationLog,
  readSnapshot,
  submitAttack,
} from "./world_boss_attack_harness.ts";
import {
  AOI,
  connected,
  NOTIFIER,
  RECEPTION,
  REN,
  withoutConnectionBetween,
  withResource,
} from "./world_boss_configuration_fixtures.ts";
import {
  FIXED_NOW,
  REFERENCE_SYNC_SNAPSHOT,
  worldBossDependencies,
} from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const TABLE = "bosstable";

const appWith = (dependencies: WorldBossDependencies): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: dependencies,
  });

const startWith = async (app: Hono, body: unknown): Promise<StartRunResponse> => {
  const response = await postJson(app, WORLD_BOSS_RUNS_PATH, JSON.stringify(body));
  assert.equal(response.status, 200);
  return startRunResponseSchema.parse(await response.json());
};

const RENAMED_TABLE: WorldBossConfiguration = {
  ...REFERENCE_SYNC_CONFIGURATION,
  nodes: REFERENCE_SYNC_CONFIGURATION.nodes.map((node) =>
    node.id === TABLE ? { ...node, label: "my-boss", position: { x: 1, y: 2 } } : node,
  ),
};

test("図の同期構成で実行を開始すると、構成の版が実行に付き、攻撃が確定する", async () => {
  const app = appWith(worldBossDependencies());

  const started = await startWith(app, { initialHp: 1, configuration: RENAMED_TABLE });

  assert.equal(started.status, "started");
  assert.deepEqual(started.run.configuration, snapshotConfiguration(RENAMED_TABLE));
  const result = confirmedResultOf(
    await submitAttack(app, started.run.runId, { attackId: "a-1", playerId: "ren", damage: 1 }),
  );
  assert.equal(result.outcome, "hitConfirmed");
  assert.deepEqual((await readSnapshot(app, started.run.runId)).boss, {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "ren", decisiveAttackId: "a-1" },
  });
});

test("構成を省いた開始は、参照の同期構成で実行する", async () => {
  const started = await startWith(appWith(worldBossDependencies()), { initialHp: 3 });

  assert.equal(started.status, "started");
  assert.deepEqual(started.run.configuration, REFERENCE_SYNC_SNAPSHOT);
});

test("線が欠けた構成の開始は、欠けた端点を返し、実行も保存先の状態も作らない", async () => {
  const cases: [WorldBossConfiguration, string[]][] = [
    [withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, AOI, RECEPTION), [AOI]],
    [withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, REN, RECEPTION), [REN]],
    [withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, RECEPTION, TABLE), [RECEPTION]],
    [INITIAL_CONFIGURATION, [AOI, REN, RECEPTION]],
  ];

  for (const [configuration, endpointNodeIds] of cases) {
    const dependencies = worldBossDependencies();

    const refused = await startWith(appWith(dependencies), { initialHp: 3, configuration });

    assert.equal(refused.status, "configurationUnresolved");
    assert.deepEqual(
      refused.problems.map((problem) => problem.nodeId),
      endpointNodeIds,
    );
    assert.deepEqual(dependencies.registry.list(), []);
    await assert.rejects(dependencies.store.readConfirmed("run-1"), /テーブルがありません/);
  }
});

test("通知の線が揃っていない構成の開始は、欠けた端点を示して開始しない", async () => {
  const dependencies = worldBossDependencies();
  const withNotification = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
    sourceNodeId: NOTIFIER,
    targetNodeId: AOI,
    operation: "notifyConfirmedState",
  });

  const refused = await startWith(appWith(dependencies), {
    initialHp: 3,
    configuration: withNotification,
  });

  assert.equal(refused.status, "configurationUnresolved");
  assert.deepEqual(
    refused.problems.map((problem) => [problem.kind, problem.nodeId]),
    [
      ["missingConnection", RECEPTION],
      ["missingConnection", NOTIFIER],
    ],
  );
  assert.deepEqual(dependencies.registry.list(), []);
});

test("同期の線と非同期の線が混ざった構成の開始は、受付を示して開始しない", async () => {
  const dependencies = worldBossDependencies();
  const mixed = connected(
    withResource(REFERENCE_SYNC_CONFIGURATION, "queue001", "sqsQueue"),
    "line0001",
    { sourceNodeId: RECEPTION, targetNodeId: "queue001", operation: "storeAcceptedAttack" },
  );

  const refused = await startWith(appWith(dependencies), { initialHp: 3, configuration: mixed });

  assert.equal(refused.status, "configurationUnresolved");
  assert.deepEqual(
    refused.problems.map((problem) => [problem.kind, problem.nodeId]),
    [["ambiguousConnection", RECEPTION]],
  );
  assert.deepEqual(dependencies.registry.list(), []);
});

test("構成に問題があれば、エミュレーターに届かなくても設定不足として返す", async () => {
  const app = appWith(
    worldBossDependencies({
      checkEmulatorHealth: async () => ({ reachable: false, reason: UNREACHABLE_REASON }),
    }),
  );

  const refused = await startWith(app, { initialHp: 3, configuration: INITIAL_CONFIGURATION });
  const unreachable = await startWith(app, {
    initialHp: 3,
    configuration: REFERENCE_SYNC_CONFIGURATION,
  });

  assert.equal(refused.status, "configurationUnresolved");
  assert.equal(unreachable.status, "emulatorUnreachable");
});

test("定義に合わない構成の開始は 400 で拒否し、実行を作らない", async () => {
  const dependencies = worldBossDependencies();
  const app = appWith(dependencies);
  const invalidConfigurations: unknown[] = [
    null,
    "referenceSync",
    { nodes: [], connections: [] },
    { ...REFERENCE_SYNC_CONFIGURATION, nodes: REFERENCE_SYNC_CONFIGURATION.nodes.slice(1) },
    {
      ...REFERENCE_SYNC_CONFIGURATION,
      connections: [
        { id: "line0001", sourceNodeId: TABLE, targetNodeId: AOI, operation: "sendAttack" },
      ],
    },
  ];

  for (const configuration of invalidConfigurations) {
    const body = JSON.stringify({ initialHp: 3, configuration });
    assert.equal((await postJson(app, WORLD_BOSS_RUNS_PATH, body)).status, 400, body);
  }
  assert.deepEqual(dependencies.registry.list(), []);
});

test("実行の構成は開始時の版に固定され、あとから別の構成で開始した実行と混ざらない", async () => {
  const dependencies = worldBossDependencies();
  const app = appWith(dependencies);

  const first = await startWith(app, { initialHp: 3, configuration: RENAMED_TABLE });
  const second = await startWith(app, { initialHp: 3 });

  assert.equal(first.status, "started");
  assert.equal(second.status, "started");
  assert.deepEqual(
    dependencies.registry.list().map((run) => run.configuration),
    [snapshotConfiguration(RENAMED_TABLE), REFERENCE_SYNC_SNAPSHOT],
  );
});

test("実行に付いた構成から実行先を解決できない攻撃は、失敗を返し、受付も確定も記録しない", async () => {
  const dependencies = worldBossDependencies();
  const app = appWith(dependencies);
  dependencies.registry.add({
    runId: "run-broken",
    initialHp: 3,
    configuration: snapshotConfiguration(INITIAL_CONFIGURATION),
    startedAt: FIXED_NOW,
    declaration: {},
    rerunOfRunId: null,
    endedAt: null,
  });

  const response = await receiveAttack(dependencies, "run-broken", {
    attackId: "a-1",
    playerId: "aoi",
    damage: 1,
  });
  const viaApi = await postJson(
    app,
    attacksPathOf("run-broken"),
    JSON.stringify({ attackId: "a-2", playerId: "aoi", damage: 1 }),
  );

  assert.equal(response.status, "failed");
  assert.match(response.reason, /実行 run-broken の構成から実行先を解決できません/);
  assert.equal(viaApi.status, 200);
  assert.deepEqual(await readObservationLog(app, "run-broken"), []);
});
