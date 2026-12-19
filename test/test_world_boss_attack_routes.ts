import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import {
  attacksPathOf,
  observationLogResponseSchema,
  observationsPathOf,
  type SubmitAttackRequest,
} from "../src/domain/worldBoss/attackSubmission.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import type { WorldBossDependencies } from "../src/runner/worldBoss/runManager.ts";
import type { WorldBossStore } from "../src/runner/worldBoss/worldBossStore.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { createMemoryWorldBossStore } from "./memory_world_boss_store.ts";
import { UNREACHABLE_REASON } from "./unreachable_world_boss_store.ts";
import {
  confirmedResultOf,
  endRunOf,
  matchingOutcomeOf,
  postJson,
  pressedAttacksOf,
  readObservationLog,
  readSnapshot,
  runSimultaneousAttacksAndResend,
  startedRunId,
  submitAttack,
} from "./world_boss_attack_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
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

const AOI_ATTACK: SubmitAttackRequest = { attackId: AOI_ATTACK_ID, playerId: "aoi", damage: 1 };
const REN_ATTACK: SubmitAttackRequest = { attackId: REN_ATTACK_ID, playerId: "ren", damage: 1 };

test("E1: HP3 から 1 回攻撃すると、保存結果は HP2・勝者未確定で、攻撃ID から確定状態まで追える", async () => {
  const app = appWith();
  const runId = await startedRunId(app, E1_NORMAL.procedure.initialHp);
  const [attack] = pressedAttacksOf(E1_NORMAL);
  assert.ok(attack);

  const result = confirmedResultOf(await submitAttack(app, runId, attack));

  const confirmed = await readSnapshot(app, runId);
  const outcome = matchingOutcomeOf(E1_NORMAL, confirmed);
  assert.deepEqual(confirmed.boss, { confirmedHp: 2, stateVersion: 1, lastHit: null });
  assert.deepEqual(confirmed.attackResults, [result]);
  const log = await readObservationLog(app, runId);
  assert.deepEqual(log, [
    {
      runId,
      sequence: 1,
      point: "accepted",
      source: "reception",
      attackId: attack.attackId,
      terminalPlayerId: "aoi",
      outcome: { status: "observed", response: null },
    },
    {
      runId,
      sequence: 2,
      point: "confirmed",
      source: "database",
      attackId: attack.attackId,
      terminalPlayerId: "aoi",
      outcome: { status: "observed", response: result },
    },
  ]);
  assert.equal(result.stateVersion, confirmed.boss.stateVersion);
  assert.deepEqual(attackOrdersOf(log).accepted, outcome.attackOrders.accepted);
  assert.deepEqual(attackOrdersOf(log).confirmed, outcome.attackOrders.confirmed);
});

test("E5: HP1 に別ID の 2 攻撃を同時に送ると、勝者は 1 人・HP は 0・もう一方は不成立で、決定打の再送は何も確定しない", async () => {
  const app = appWith();
  const runId = await startedRunId(app, E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp);

  const { outcome, log } = await runSimultaneousAttacksAndResend(
    app,
    E5_SIMULTANEOUS_AND_RESEND,
    runId,
    (attacks) => attacks,
  );

  assert.equal(outcome.confirmed.boss.confirmedHp, 0);
  assert.deepEqual(attackOrdersOf(log).confirmed, outcome.attackOrders.confirmed);
  assert.deepEqual(
    log.map((event) => [event.sequence, event.point, event.source, event.outcome.status]),
    [
      [1, "accepted", "reception", "observed"],
      [2, "accepted", "reception", "observed"],
      [3, "confirmed", "database", "observed"],
      [4, "confirmed", "database", "observed"],
      [5, "accepted", "reception", "observed"],
      [6, "confirmed", "database", "observed"],
    ],
  );
  assert.deepEqual(log[5]?.outcome, log[2]?.outcome);
});

test("E5: 送る順を逆にすると勝者が入れ替わり、どちらの結果も期待のどれかに合う", async () => {
  const app = appWith();
  const runId = await startedRunId(app, E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp);

  const { outcome } = await runSimultaneousAttacksAndResend(
    app,
    E5_SIMULTANEOUS_AND_RESEND,
    runId,
    (attacks) => attacks.toReversed(),
  );

  assert.deepEqual(outcome.confirmed.boss.lastHit, {
    winnerPlayerId: "ren",
    decisiveAttackId: REN_ATTACK_ID,
  });
});

test("攻撃は実行ごとに分かれ、同じ攻撃ID でも別の実行の HP を減らさない", async () => {
  const app = appWith();
  const first = await startedRunId(app, 3);
  const second = await startedRunId(app, 3);

  await submitAttack(app, first, AOI_ATTACK);
  await submitAttack(app, first, REN_ATTACK);
  await submitAttack(app, second, AOI_ATTACK);

  assert.equal((await readSnapshot(app, first)).boss.confirmedHp, 1);
  assert.equal((await readSnapshot(app, second)).boss.confirmedHp, 2);
  assert.equal((await readObservationLog(app, first)).length, 4);
  assert.equal((await readObservationLog(app, second)).length, 2);
});

test("攻撃として読めない入力は 400 で拒否し、観測も確定も残さない", async () => {
  const app = appWith();
  const runId = await startedRunId(app, 3);
  const invalidBodies = [
    "",
    "not json",
    "null",
    "{}",
    "[]",
    JSON.stringify({ ...AOI_ATTACK, attackId: "" }),
    JSON.stringify({ ...AOI_ATTACK, attackId: undefined }),
    JSON.stringify({ ...AOI_ATTACK, playerId: "kai" }),
    JSON.stringify({ ...AOI_ATTACK, damage: 0 }),
    JSON.stringify({ ...AOI_ATTACK, damage: -1 }),
    JSON.stringify({ ...AOI_ATTACK, damage: 1.5 }),
    JSON.stringify({ ...AOI_ATTACK, damage: "1" }),
  ];

  for (const body of invalidBodies) {
    assert.equal((await postJson(app, attacksPathOf(runId), body)).status, 400, body);
  }
  assert.deepEqual(await readObservationLog(app, runId), []);
  assert.deepEqual((await readSnapshot(app, runId)).attackResults, []);
});

test("知らない実行への攻撃と観測記録の読出しは 404 を返す", async () => {
  const app = appWith();
  await startedRunId(app, 3);

  const attack = await postJson(app, attacksPathOf("run-unknown"), JSON.stringify(AOI_ATTACK));
  const observations = await app.request(observationsPathOf("run-unknown"));

  assert.equal(attack.status, 404);
  assert.equal(observations.status, 404);
  assert.match(JSON.stringify(await attack.json()), /run-unknown/);
});

test("終了した実行への攻撃は 409 で拒否して観測を足さず、それまでの観測記録は読める", async () => {
  const app = appWith();
  const runId = await startedRunId(app, 3);
  await submitAttack(app, runId, AOI_ATTACK);
  await endRunOf(app, runId);

  const attack = await postJson(app, attacksPathOf(runId), JSON.stringify(REN_ATTACK));

  assert.equal(attack.status, 409);
  assert.match(JSON.stringify(await attack.json()), /終了しています/);
  const read = observationLogResponseSchema.parse(
    await (await app.request(observationsPathOf(runId))).json(),
  );
  assert.equal(read.run.endedAt, FIXED_NOW);
  assert.deepEqual(
    read.observations.map((event) => [event.point, event.attackId]),
    [
      ["accepted", AOI_ATTACK_ID],
      ["confirmed", AOI_ATTACK_ID],
    ],
  );
});

const storeFailingOnCommit = (store: WorldBossStore, error: Error): WorldBossStore => ({
  ...store,
  commitVerdict: async () => {
    throw error;
  },
});

test("確定に失敗した攻撃は、失敗の応答と失敗の観測を残し、成功の結果も確定も作らない", async () => {
  const store = createMemoryWorldBossStore();
  const app = appWith({ store: storeFailingOnCommit(store, new Error("保存先が応答しません")) });
  const runId = await startedRunId(app, 3);

  const response = await submitAttack(app, runId, AOI_ATTACK);

  assert.equal(response.status, "failed");
  assert.match(
    JSON.stringify(response),
    new RegExp(`${runId}.*${AOI_ATTACK_ID}.*保存先が応答しません`),
  );
  assert.equal("result" in response, false);
  const log = await readObservationLog(app, runId);
  assert.deepEqual(
    log.map((event) => [event.point, event.source, event.outcome.status]),
    [
      ["accepted", "reception", "observed"],
      ["confirmed", "reception", "failed"],
    ],
  );
  assert.match(JSON.stringify(log[1]?.outcome), /保存先が応答しません/);
  assert.deepEqual(attackOrdersOf(log).confirmed, []);
  assert.deepEqual(await store.readConfirmed(runId), {
    boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
    attackResults: [],
  });
});

test("エミュレーターに届かない攻撃は、接続失敗と起動方法を返し、失敗の観測に理由を残す", async () => {
  const store = createMemoryWorldBossStore();
  const unreachable = storeFailingOnCommit(
    store,
    new EmulatorUnreachableError(UNREACHABLE_REASON, LOCAL_EMULATOR_BACKEND),
  );
  const app = appWith({ store: unreachable });
  const runId = await startedRunId(app, 1);

  const response = await submitAttack(app, runId, AOI_ATTACK);

  assert.deepEqual(response, {
    status: "emulatorUnreachable",
    reason: UNREACHABLE_REASON,
    retryCommand: "pnpm emulator:start",
  });
  const log = await readObservationLog(app, runId);
  assert.deepEqual(log[1]?.outcome, {
    status: "failed",
    reason: `AWS に接続できません: ${UNREACHABLE_REASON}`,
  });
  assert.equal((await store.readBoss(runId))?.lastHit, null);
});

test("失敗した攻撃を同じ攻撃ID で送り直すと、一度だけ確定する", async () => {
  const store = createMemoryWorldBossStore();
  const failures = { remaining: 1 };
  const flaky: WorldBossStore = {
    ...store,
    commitVerdict: async (runId, verdict) => {
      if (failures.remaining > 0) {
        failures.remaining -= 1;
        throw new Error("保存先が応答しません");
      }
      return store.commitVerdict(runId, verdict);
    },
  };
  const app = appWith({ store: flaky });
  const runId = await startedRunId(app, 3);

  const failed = await submitAttack(app, runId, AOI_ATTACK);
  const retried = await submitAttack(app, runId, AOI_ATTACK);

  assert.equal(failed.status, "failed");
  assert.equal(retried.status, "confirmed");
  assert.equal(confirmedResultOf(retried).confirmedHp, 2);
  assert.deepEqual(attackOrdersOf(await readObservationLog(app, runId)).confirmed, [AOI_ATTACK_ID]);
});
