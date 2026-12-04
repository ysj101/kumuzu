import assert from "node:assert/strict";
import type { Hono } from "hono";
import type { RunId } from "../src/domain/worldBoss/attack.ts";
import {
  attacksPathOf,
  observationLogResponseSchema,
  observationsPathOf,
  submitAttackResponseSchema,
  type SubmitAttackRequest,
  type SubmitAttackResponse,
} from "../src/domain/worldBoss/attackSubmission.ts";
import type { AttackResult, ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import type {
  ExpectedOutcome,
  ExperimentScenario,
  ReferenceConfiguration,
} from "../src/domain/worldBoss/experimentExpectation.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import {
  WORLD_BOSS_RUNS_PATH,
  confirmedStatePathOf,
  confirmedStateResponseSchema,
  endRunPathOf,
  startRunResponseSchema,
} from "../src/domain/worldBoss/run.ts";

export const postJson = (app: Hono, path: string, body?: string) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body });

export const startedRunId = async (app: Hono, initialHp: number): Promise<RunId> => {
  const response = await postJson(app, WORLD_BOSS_RUNS_PATH, JSON.stringify({ initialHp }));
  const started = startRunResponseSchema.parse(await response.json());
  assert.equal(started.status, "started");
  return started.run.runId;
};

export const submitAttack = async (
  app: Hono,
  runId: RunId,
  attack: SubmitAttackRequest,
): Promise<SubmitAttackResponse> => {
  const response = await postJson(app, attacksPathOf(runId), JSON.stringify(attack));
  assert.equal(response.status, 200);
  return submitAttackResponseSchema.parse(await response.json());
};

export const confirmedResultOf = (response: SubmitAttackResponse): AttackResult => {
  assert.equal(response.status, "confirmed");
  return response.result;
};

export const readSnapshot = async (app: Hono, runId: RunId): Promise<ConfirmedSnapshot> => {
  const response = await app.request(confirmedStatePathOf(runId));
  const read = confirmedStateResponseSchema.parse(await response.json());
  assert.equal(read.status, "read");
  return read.confirmed;
};

export const readObservationLog = async (app: Hono, runId: RunId): Promise<ObservationLog> => {
  const response = await app.request(observationsPathOf(runId));
  assert.equal(response.status, 200);
  return observationLogResponseSchema.parse(await response.json()).observations;
};

export const endRunOf = async (app: Hono, runId: RunId): Promise<void> => {
  assert.equal((await postJson(app, endRunPathOf(runId))).status, 200);
};

// 保留と解放は実験装置の仕事なので、ここでは手順の押下だけを攻撃として取り出す
export const pressedAttacksOf = (scenario: ExperimentScenario): SubmitAttackRequest[] =>
  scenario.procedure.steps.flatMap((step) =>
    step.action === "press"
      ? [{ attackId: step.attackId, playerId: step.playerId, damage: step.damage }]
      : [],
  );

const expectedOutcomesOf = (
  scenario: ExperimentScenario,
  configuration: ReferenceConfiguration,
): ExpectedOutcome[] =>
  scenario.expectations.flatMap((expectation) => {
    if (expectation.configuration !== configuration) {
      return [];
    }
    return expectation.kind === "oneOfOutcomes" ? expectation.outcomes : [expectation.outcome];
  });

export const matchingOutcomeOf = (
  scenario: ExperimentScenario,
  confirmed: ConfirmedSnapshot,
  configuration: ReferenceConfiguration = "referenceSync",
): ExpectedOutcome => {
  const outcome = expectedOutcomesOf(scenario, configuration).find((candidate) => {
    try {
      assert.deepEqual(confirmed, candidate.confirmed);
      return true;
    } catch {
      return false;
    }
  });
  assert.ok(outcome, `期待のどれにも合わない確定状態です: ${JSON.stringify(confirmed)}`);
  return outcome;
};

const observedAttackIdsAt = (log: ObservationLog, point: "accepted" | "confirmed"): string[] =>
  log
    .flatMap((event) =>
      event.point === point && event.outcome.status === "observed" ? [event.attackId] : [],
    )
    .toSorted();

const byAttackId = (left: AttackResult, right: AttackResult): number =>
  left.attackId < right.attackId ? -1 : 1;

const sendTogether = async (
  app: Hono,
  runId: RunId,
  attacks: SubmitAttackRequest[],
): Promise<AttackResult[]> => {
  const responses = await Promise.all(attacks.map((attack) => submitAttack(app, runId, attack)));
  assert.deepEqual(
    responses.map((response) => response.status === "confirmed" && response.newlyConfirmed),
    attacks.map(() => true),
  );
  return responses.map(confirmedResultOf);
};

const onlyHitOf = (results: AttackResult[]): AttackResult => {
  const [hit, ...otherHits] = results.filter((result) => result.outcome === "hitConfirmed");
  assert.ok(hit, "命中が確定した攻撃がありません");
  assert.deepEqual(otherHits, [], "命中が二重に確定しています");
  return hit;
};

const assertResendConfirmsNothing = async (
  app: Hono,
  runId: RunId,
  attack: SubmitAttackRequest,
  recorded: AttackResult,
): Promise<void> => {
  const before = await readSnapshot(app, runId);

  const resent = await submitAttack(app, runId, attack);

  assert.deepEqual(resent, { status: "confirmed", result: recorded, newlyConfirmed: false });
  assert.deepEqual(await readSnapshot(app, runId), before);
};

export type SimultaneousRound = { outcome: ExpectedOutcome; log: ObservationLog };

// 手順の押下を同時に送り、決定打を同じ ID で再送して、二重の確定が無いことを確かめる
export const runSimultaneousAttacksAndResend = async (
  app: Hono,
  scenario: ExperimentScenario,
  runId: RunId,
  sendOrderOf: (attacks: SubmitAttackRequest[]) => SubmitAttackRequest[],
): Promise<SimultaneousRound> => {
  const attacks = pressedAttacksOf(scenario);
  const results = await sendTogether(app, runId, sendOrderOf(attacks));
  const confirmed = await readSnapshot(app, runId);
  const decisive = onlyHitOf(results);
  const winner = attacks.find((attack) => attack.attackId === decisive.attackId);
  assert.ok(winner);
  assert.deepEqual(results.toSorted(byAttackId), confirmed.attackResults.toSorted(byAttackId));

  await assertResendConfirmsNothing(app, runId, winner, decisive);

  const log = await readObservationLog(app, runId);
  const sentAttackIds = [...attacks.map((attack) => attack.attackId), winner.attackId].toSorted();
  assert.deepEqual(observedAttackIdsAt(log, "accepted"), sentAttackIds);
  assert.deepEqual(observedAttackIdsAt(log, "confirmed"), sentAttackIds);
  return { outcome: matchingOutcomeOf(scenario, confirmed), log };
};
