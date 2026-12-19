import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import { attackProgressesOf } from "../src/domain/worldBoss/attackProgress.ts";
import {
  decisiveResendsPathOf,
  experimentPathOf,
  experimentRecordResponseSchema,
  holdAttackResponseSchema,
  holdsPathOf,
  pressAttackResponseSchema,
  pressesPathOf,
  procedurePathOf,
  procedureRunResponseSchema,
  releaseAttacksResponseSchema,
  releasesPathOf,
} from "../src/domain/worldBoss/experimentControl.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  endRunOf,
  postJson,
  readObservationLog,
  readSnapshot,
  startedRunId,
  submitAttack,
} from "./world_boss_attack_harness.ts";
import {
  AOI_ATTACK,
  HOLD_AOI,
  PRESS_AOI,
  PRESS_REN,
  REN_ATTACK,
  assertMatchesExpectation,
} from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID, E2_LAST_HIT, REN_ATTACK_ID } from "./world_boss_fixtures.ts";
import { FIXED_NOW, worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const E2_INITIAL_HP = E2_LAST_HIT.procedure.initialHp;
const HOLD_AOI_BODY = JSON.stringify({ attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" });
const RELEASE_AOI_BODY = JSON.stringify({ attackIds: [AOI_ATTACK_ID] });

const experimentApp = (): Hono =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(FIXED_NOW),
    worldBoss: worldBossDependencies(),
  });

const okJson = async (response: Response): Promise<unknown> => {
  assert.equal(response.status, 200);
  return response.json();
};

const errorOf = async (response: Response, status: number): Promise<string> => {
  assert.equal(response.status, status);
  return JSON.stringify(await response.json());
};

test("API: 保留 → 押下 2 回 → 解放 → 記録の読出しで E2 を通せる", async () => {
  const app = experimentApp();
  const runId = await startedRunId(app, E2_INITIAL_HP);

  const hold = holdAttackResponseSchema.parse(
    await okJson(await postJson(app, holdsPathOf(runId), HOLD_AOI_BODY)),
  );
  const aoiPress = pressAttackResponseSchema.parse(
    await okJson(await postJson(app, pressesPathOf(runId), JSON.stringify(AOI_ATTACK))),
  );
  const renPress = pressAttackResponseSchema.parse(
    await okJson(await postJson(app, pressesPathOf(runId), JSON.stringify(REN_ATTACK))),
  );
  const release = releaseAttacksResponseSchema.parse(
    await okJson(await postJson(app, releasesPathOf(runId), RELEASE_AOI_BODY)),
  );
  const record = experimentRecordResponseSchema.parse(
    await okJson(await app.request(experimentPathOf(runId))),
  );

  assert.equal(hold.status, "holdArmed");
  assert.deepEqual(aoiPress, {
    status: "held",
    attackId: AOI_ATTACK_ID,
    holdPoint: "beforeAcceptance",
  });
  assert.equal(renPress.status === "confirmed" && renPress.result.outcome, "hitConfirmed");
  assert.equal(release.status, "released");
  assert.deepEqual(
    release.deliveries.map(({ attackId, response }) => [
      attackId,
      response.status === "confirmed" && response.result.outcome,
    ]),
    [[AOI_ATTACK_ID, "rejectedAfterDefeat"]],
  );
  assertMatchesExpectation(E2_LAST_HIT, await readSnapshot(app, runId), record.observations);
  assert.deepEqual(record.executedSteps, [
    HOLD_AOI,
    PRESS_AOI,
    PRESS_REN,
    { action: "release", attackId: AOI_ATTACK_ID },
  ]);
  assert.deepEqual(record.observations, await readObservationLog(app, runId));
  assert.deepEqual(
    attackProgressesOf(record.observations).map((progress) => progress.attackId),
    [AOI_ATTACK_ID, REN_ATTACK_ID],
  );
});

test("API: 手順をまとめて実行でき、決定打の再送は新しい確定を作らない", async () => {
  const app = experimentApp();
  const runId = await startedRunId(app, E2_INITIAL_HP);

  const run = procedureRunResponseSchema.parse(
    await okJson(
      await postJson(app, procedurePathOf(runId), JSON.stringify(E2_LAST_HIT.procedure)),
    ),
  );
  const resend = pressAttackResponseSchema.parse(
    await okJson(await postJson(app, decisiveResendsPathOf(runId))),
  );

  assert.equal(run.status, "completed");
  const confirmed = await readSnapshot(app, runId);
  const log = await readObservationLog(app, runId);
  assertMatchesExpectation(E2_LAST_HIT, confirmed, log);
  assert.deepEqual(resend, {
    status: "confirmed",
    result: confirmed.attackResults[0],
    newlyConfirmed: false,
  });
  assert.deepEqual(attackOrdersOf(log).confirmed, [REN_ATTACK_ID, AOI_ATTACK_ID]);
});

test("API: 保留を通さない攻撃の送信は、これまでどおり受付に直接届く", async () => {
  const app = experimentApp();
  const runId = await startedRunId(app, 3);
  await postJson(app, holdsPathOf(runId), HOLD_AOI_BODY);

  const direct = await submitAttack(app, runId, REN_ATTACK);

  assert.equal(direct.status, "confirmed");
  assert.deepEqual(
    (await readObservationLog(app, runId)).map((event) => event.point),
    ["accepted", "confirmed"],
  );
});

test("API: 規則に反する操作は 409 と理由を返し、読めない依頼は 400 を返す", async () => {
  const app = experimentApp();
  const runId = await startedRunId(app, 3);
  await postJson(app, pressesPathOf(runId), JSON.stringify(REN_ATTACK));
  const holdRen = JSON.stringify({ attackId: REN_ATTACK_ID, holdPoint: "beforeAcceptance" });

  assert.match(await errorOf(await postJson(app, holdsPathOf(runId), holdRen), 409), /押下より後/);
  assert.match(
    await errorOf(await postJson(app, releasesPathOf(runId), RELEASE_AOI_BODY), 409),
    /保留中で押下済み/,
  );
  assert.match(
    await errorOf(await postJson(app, decisiveResendsPathOf(runId)), 409),
    /まだ確定していない/,
  );
  assert.match(
    await errorOf(
      await postJson(app, procedurePathOf(runId), JSON.stringify(E2_LAST_HIT.procedure)),
      409,
    ),
    /初期HP/,
  );
  const invalidRequests: [string, string][] = [
    [holdsPathOf(runId), "{}"],
    [holdsPathOf(runId), JSON.stringify({ attackId: AOI_ATTACK_ID, holdPoint: "afterAcceptance" })],
    [pressesPathOf(runId), "not json"],
    [pressesPathOf(runId), JSON.stringify({ ...AOI_ATTACK, damage: 0 })],
    [releasesPathOf(runId), JSON.stringify({ attackIds: [] })],
    [releasesPathOf(runId), JSON.stringify({ attackId: AOI_ATTACK_ID })],
    [procedurePathOf(runId), JSON.stringify({ initialHp: 3, steps: [] })],
    [
      procedurePathOf(runId),
      JSON.stringify({ initialHp: 3, steps: [{ action: "release", attackId: AOI_ATTACK_ID }] }),
    ],
  ];
  for (const [path, body] of invalidRequests) {
    assert.equal((await postJson(app, path, body)).status, 400, `${path} ${body}`);
  }
  assert.deepEqual(
    (await readObservationLog(app, runId)).map((event) => event.point),
    ["pressed", "accepted", "confirmed", "terminalReflected"],
  );
});

test("API: 知らない実行は 404、終了した実行への操作は 409 で、終了後も記録は読める", async () => {
  const app = experimentApp();
  const runId = await startedRunId(app, 3);
  await postJson(app, holdsPathOf(runId), HOLD_AOI_BODY);
  await postJson(app, pressesPathOf(runId), JSON.stringify(AOI_ATTACK));
  await endRunOf(app, runId);
  const requestsOf = (target: string): (Response | Promise<Response>)[] => [
    postJson(app, holdsPathOf(target), HOLD_AOI_BODY),
    postJson(app, pressesPathOf(target), JSON.stringify(REN_ATTACK)),
    postJson(app, releasesPathOf(target), RELEASE_AOI_BODY),
    postJson(app, decisiveResendsPathOf(target)),
    postJson(app, procedurePathOf(target), JSON.stringify(E2_LAST_HIT.procedure)),
  ];

  const onEnded = await Promise.all(requestsOf(runId));
  const onUnknown = await Promise.all(requestsOf("run-unknown"));

  assert.deepEqual(
    onEnded.map((response) => response.status),
    [409, 409, 409, 409, 409],
  );
  assert.deepEqual(
    onUnknown.map((response) => response.status),
    [404, 404, 404, 404, 404],
  );
  assert.match(
    await errorOf(await app.request(experimentPathOf("run-unknown")), 404),
    /run-unknown/,
  );
  const record = experimentRecordResponseSchema.parse(
    await okJson(await app.request(experimentPathOf(runId))),
  );
  assert.equal(record.run.endedAt, FIXED_NOW);
  assert.deepEqual(record.executedSteps, [HOLD_AOI, PRESS_AOI]);
  assert.deepEqual(
    record.observations.map((event) => [event.point, event.source]),
    [
      ["pressed", "terminal"],
      ["held", "experimentRig"],
      ["terminalReflected", "terminal"],
    ],
  );
});
