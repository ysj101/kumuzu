import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Hono } from "hono";
import { test } from "node:test";
import type { RunId } from "../../src/domain/worldBoss/attack.ts";
import type { SubmitAttackRequest } from "../../src/domain/worldBoss/attackSubmission.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { createRunnerApp } from "../../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "../memory_private_network.ts";
import { createEmulatorWorldBossStore } from "../../src/runner/worldBoss/emulatorWorldBossStore.ts";
import { createExperimentRig } from "../../src/runner/worldBoss/experimentRig.ts";
import { createObservationRecorder } from "../../src/runner/worldBoss/observationRecorder.ts";
import { createWorldBossRunRegistry } from "../../src/runner/worldBoss/runRegistry.ts";
import { createMemoryGateway } from "../memory_gateway.ts";
import {
  confirmedResultOf,
  endRunOf,
  matchingOutcomeOf,
  pressedAttacksOf,
  readObservationLog,
  readSnapshot,
  runSimultaneousAttacksAndResend,
  startedRunId,
  submitAttack,
} from "../world_boss_attack_harness.ts";
import { E1_NORMAL, E5_SIMULTANEOUS_AND_RESEND } from "../world_boss_fixtures.ts";
import { emulatorAsyncPath } from "./emulator_async_path.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";

const E5_ROUNDS = 20;

type SendOrder = (attacks: SubmitAttackRequest[]) => SubmitAttackRequest[];
// 送り出す順で勝者が片寄らないように、回ごとに入れ替える
const SEND_ORDERS: SendOrder[] = [(attacks) => attacks, (attacks) => attacks.toReversed()];

const sendOrderOf = (round: number): SendOrder =>
  SEND_ORDERS[round % SEND_ORDERS.length] ?? ((attacks) => attacks);

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));
const checkHealth = () => checkEmulatorHealth(files.caCertificatePath);

const emulatorApp = (): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: checkHealth,
    gateway: createMemoryGateway(),
    now: () => new Date(),
    worldBoss: {
      backend: LOCAL_EMULATOR_BACKEND,
      checkEmulatorHealth: checkHealth,
      store: createEmulatorWorldBossStore({ files, checkHealth }),
      registry: createWorldBossRunRegistry(),
      observations: createObservationRecorder(),
      experimentRig: createExperimentRig(),
      asyncPath: emulatorAsyncPath(),
      issueRunId: () => `sync-attack-${randomUUID()}`,
      now: () => new Date(),
    },
  });

// 成否にかかわらず実行を終了して、共用のテーブルに項目を残さない
const withRun = async <Result>(
  app: Hono,
  initialHp: number,
  body: (runId: RunId) => Promise<Result>,
): Promise<Result> => {
  const runId = await startedRunId(app, initialHp);
  try {
    return await body(runId);
  } finally {
    await endRunOf(app, runId);
  }
};

test("AWS Emulator: E1 の攻撃は、保存先で HP2・勝者未確定になり、確定の観測と一致する", async () => {
  const app = emulatorApp();
  const [attack] = pressedAttacksOf(E1_NORMAL);
  assert.ok(attack);

  await withRun(app, E1_NORMAL.procedure.initialHp, async (runId) => {
    const result = confirmedResultOf(await submitAttack(app, runId, attack));

    const confirmed = await readSnapshot(app, runId);
    matchingOutcomeOf(E1_NORMAL, confirmed);
    assert.deepEqual(confirmed.attackResults, [result]);
    assert.deepEqual(
      (await readObservationLog(app, runId)).map((event) => [event.point, event.outcome.status]),
      [
        ["accepted", "observed"],
        ["confirmed", "observed"],
      ],
    );
  });
});

test("AWS Emulator: E5 を繰り返しても、勝者は毎回 1 人で、決定打の再送は何も確定しない", async () => {
  const app = emulatorApp();
  const rounds = Array.from({ length: E5_ROUNDS }, (unused, round) => round);

  for (const round of rounds) {
    await withRun(app, E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp, async (runId) => {
      const { outcome } = await runSimultaneousAttacksAndResend(
        app,
        E5_SIMULTANEOUS_AND_RESEND,
        runId,
        sendOrderOf(round),
      );
      assert.equal(outcome.confirmed.boss.confirmedHp, 0);
    });
  }
});
