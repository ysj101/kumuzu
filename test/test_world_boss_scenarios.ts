import assert from "node:assert/strict";
import { test } from "node:test";
import {
  experimentExpectationSchema,
  experimentScenarioSchema,
} from "../src/domain/worldBoss/experimentExpectation.ts";
import type {
  ExpectedOutcome,
  ExperimentScenario,
} from "../src/domain/worldBoss/experimentExpectation.ts";
import { observationLogSchema } from "../src/domain/worldBoss/observationEvent.ts";
import type { ObservationLog } from "../src/domain/worldBoss/observationEvent.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { playerIdSchema } from "../src/domain/worldBoss/player.ts";
import type { PlayerId } from "../src/domain/worldBoss/player.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E1_REFERENCE_SYNC_LOG,
  E2_LAST_HIT,
  E2_REFERENCE_SYNC_LOG,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const fixedOutcomeOf = (scenario: ExperimentScenario): ExpectedOutcome => {
  const expectation = scenario.expectations.find(
    (candidate) => candidate.configuration === "referenceSync",
  );
  if (expectation?.kind !== "fixedOutcome") {
    throw new Error(`参照同期構成で結果を固定する期待がありません: ${scenario.id}`);
  }
  return expectation.outcome;
};

const pressedAttackIdsOf = (scenario: ExperimentScenario): string[] =>
  scenario.procedure.steps.flatMap((step) => (step.action === "press" ? [step.attackId] : []));

const lastReadOf = (log: ObservationLog): unknown =>
  log.findLast((event) => event.point === "confirmedStateRead")?.outcome;

const lastDisplayOf = (log: ObservationLog, playerId: PlayerId): unknown =>
  log.findLast(
    (event) => event.point === "terminalReflected" && event.terminalPlayerId === playerId,
  )?.outcome;

const CASES = [
  { scenario: E1_NORMAL, log: E1_REFERENCE_SYNC_LOG },
  { scenario: E2_LAST_HIT, log: E2_REFERENCE_SYNC_LOG },
];

CASES.forEach(({ scenario, log }) => {
  test(`${scenario.id} の手順と期待、観測記録は契約に適合する`, () => {
    assert.deepEqual(experimentScenarioSchema.parse(scenario), scenario);
    assert.deepEqual(observationLogSchema.parse(log), log);
  });

  test(`${scenario.id} の期待する押下順は、手順の押下の並びと一致する`, () => {
    assert.deepEqual(fixedOutcomeOf(scenario).attackOrders.pressed, pressedAttackIdsOf(scenario));
  });

  test(`${scenario.id} の観測記録から、期待する順序、確定状態、端末表示を読める`, () => {
    const outcome = fixedOutcomeOf(scenario);

    assert.deepEqual(attackOrdersOf(log), outcome.attackOrders);
    assert.deepEqual(lastReadOf(log), { status: "observed", response: outcome.confirmed });
    assert.deepEqual(
      outcome.terminalDisplays.map((display) => display.playerId),
      playerIdSchema.options,
    );
    outcome.terminalDisplays.forEach((display) => {
      assert.deepEqual(lastDisplayOf(log, display.playerId), {
        status: "observed",
        response: display,
      });
    });
  });
});

test("E1 は HP3 から HP2 になり、勝者は未確定で、両端末が HP2 を見せる", () => {
  const outcome = fixedOutcomeOf(E1_NORMAL);

  assert.equal(E1_NORMAL.procedure.initialHp, 3);
  assert.deepEqual(outcome.confirmed.boss, { confirmedHp: 2, stateVersion: 1, lastHit: null });
  assert.deepEqual(
    outcome.terminalDisplays.map((display) => display.displayedHp),
    [2, 2],
  );
});

test("E2 はアオイが先に押し、レンが先に確定して勝者になり、アオイの攻撃は不成立で残る", () => {
  const outcome = fixedOutcomeOf(E2_LAST_HIT);

  assert.equal(E2_LAST_HIT.procedure.initialHp, 1);
  assert.equal(outcome.attackOrders.pressed?.[0], AOI_ATTACK_ID);
  assert.equal(outcome.attackOrders.confirmed?.[0], REN_ATTACK_ID);
  assert.deepEqual(outcome.confirmed.boss.lastHit, {
    winnerPlayerId: "ren",
    decisiveAttackId: REN_ATTACK_ID,
  });
  assert.deepEqual(
    outcome.confirmed.attackResults.map((result) => [result.attackId, result.outcome]),
    [
      [REN_ATTACK_ID, "hitConfirmed"],
      [AOI_ATTACK_ID, "rejectedAfterDefeat"],
    ],
  );
});

test("E2 はアオイの入力だけを保留し、レンの確定を待ってから解放する", () => {
  assert.deepEqual(
    E2_LAST_HIT.procedure.steps.map((step) => step.action),
    ["hold", "press", "press", "awaitObservation", "release", "awaitObservation", "observe"],
  );
});

const renWins = fixedOutcomeOf(E2_LAST_HIT);

const aoiWins: ExpectedOutcome = {
  confirmed: {
    boss: {
      confirmedHp: 0,
      stateVersion: 1,
      lastHit: { winnerPlayerId: "aoi", decisiveAttackId: AOI_ATTACK_ID },
    },
    attackResults: [
      {
        attackId: AOI_ATTACK_ID,
        playerId: "aoi",
        damage: 1,
        outcome: "hitConfirmed",
        confirmedHp: 0,
        stateVersion: 1,
        decisive: true,
      },
    ],
  },
  terminalDisplays: [],
  attackOrders: {},
};

test("複数の結果がありうる期待は、勝者の違う結果を並べて表せる", () => {
  const expectation = {
    kind: "oneOfOutcomes",
    configuration: "referenceSync",
    outcomes: [aoiWins, renWins],
  };

  assert.deepEqual(experimentExpectationSchema.parse(expectation), expectation);
});

test("複数の結果がありうる期待に、結果が一つしかなければ受け付けない", () => {
  const expectation = {
    kind: "oneOfOutcomes",
    configuration: "referenceSync",
    outcomes: [aoiWins],
  };

  assert.equal(experimentExpectationSchema.safeParse(expectation).success, false);
});

test("期待は、未知の種類、未知の構成、契約に合わない確定状態を受け付けない", () => {
  const fixed = { kind: "fixedOutcome", configuration: "referenceSync", outcome: renWins };
  const winnerBeforeDefeat = {
    ...renWins,
    confirmed: { ...renWins.confirmed, boss: { ...renWins.confirmed.boss, confirmedHp: 1 } },
  };

  assert.equal(experimentExpectationSchema.safeParse(fixed).success, true);
  assert.equal(experimentExpectationSchema.safeParse({ ...fixed, kind: "any" }).success, false);
  assert.equal(
    experimentExpectationSchema.safeParse({ ...fixed, configuration: "lambda" }).success,
    false,
  );
  assert.equal(
    experimentExpectationSchema.safeParse({ ...fixed, outcome: winnerBeforeDefeat }).success,
    false,
  );
});

test("実験の定義は、期待が空、手順が欠落していれば受け付けない", () => {
  assert.equal(
    experimentScenarioSchema.safeParse({ ...E1_NORMAL, expectations: [] }).success,
    false,
  );
  assert.equal(
    experimentScenarioSchema.safeParse({ ...E1_NORMAL, procedure: undefined }).success,
    false,
  );
  assert.equal(experimentScenarioSchema.safeParse({ ...E1_NORMAL, id: "" }).success, false);
});

const e5OutcomesOf = (): ExpectedOutcome[] => {
  const [expectation] = E5_SIMULTANEOUS_AND_RESEND.expectations;
  if (expectation?.kind !== "oneOfOutcomes") {
    throw new Error("E5 の期待は、複数の結果のどれかになる形です");
  }
  return expectation.outcomes;
};

test("E5 の手順と期待は契約に適合し、押下順は手順の押下の並びと一致する", () => {
  assert.deepEqual(
    experimentScenarioSchema.parse(E5_SIMULTANEOUS_AND_RESEND),
    E5_SIMULTANEOUS_AND_RESEND,
  );
  e5OutcomesOf().forEach((outcome) => {
    assert.deepEqual(outcome.attackOrders.pressed, pressedAttackIdsOf(E5_SIMULTANEOUS_AND_RESEND));
  });
});

test("E5 は HP1 の二つの攻撃を同時に解放し、両方の確定を待ってから決定打を再送する", () => {
  assert.equal(E5_SIMULTANEOUS_AND_RESEND.procedure.initialHp, 1);
  assert.deepEqual(
    E5_SIMULTANEOUS_AND_RESEND.procedure.steps.map((step) => step.action),
    [
      "hold",
      "hold",
      "press",
      "press",
      "releaseTogether",
      "awaitObservation",
      "awaitObservation",
      "resendDecisive",
      "observe",
    ],
  );
});

test("E5 の期待は、どちらが勝っても勝者は 1 人・HP は 0・もう一方は不成立で、受付順は固定しない", () => {
  const outcomes = e5OutcomesOf();

  assert.deepEqual(
    outcomes.map((outcome) => outcome.confirmed.boss.lastHit?.winnerPlayerId),
    ["aoi", "ren"],
  );
  outcomes.forEach((outcome) => {
    const decisiveAttackId = outcome.confirmed.boss.lastHit?.decisiveAttackId;
    assert.deepEqual(
      { ...outcome.confirmed.boss, lastHit: null },
      { confirmedHp: 0, stateVersion: 1, lastHit: null },
    );
    assert.deepEqual(
      outcome.confirmed.attackResults.map((result) => result.outcome),
      ["hitConfirmed", "rejectedAfterDefeat"],
    );
    assert.equal(outcome.attackOrders.confirmed?.[0], decisiveAttackId);
    assert.equal(outcome.attackOrders.accepted, undefined);
  });
});
