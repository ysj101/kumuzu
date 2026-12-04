import assert from "node:assert/strict";
import { test } from "node:test";
import {
  armedHoldPointOf,
  pressedAttackOf,
  stepProblemsAfter,
} from "../src/domain/worldBoss/executedSteps.ts";
import {
  procedureProblemsOf,
  type ExperimentStep,
} from "../src/domain/worldBoss/experimentProcedure.ts";
import {
  AOI_ATTACK,
  HOLD_AOI,
  HOLD_REN,
  PRESS_AOI,
  PRESS_REN,
  REN_ATTACK,
} from "./world_boss_experiment_harness.ts";
import { AOI_ATTACK_ID, E2_LAST_HIT, REN_ATTACK_ID } from "./world_boss_fixtures.ts";

const RELEASE_AOI: ExperimentStep = { action: "release", attackId: AOI_ATTACK_ID };
const RELEASE_BOTH: ExperimentStep = {
  action: "releaseTogether",
  attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID],
};

test("続きの手順の問題は、手順の契約がまとめて見つける問題と同じになる", () => {
  const cases: ExperimentStep[][] = [
    [PRESS_AOI, HOLD_AOI],
    [HOLD_AOI, HOLD_AOI],
    [RELEASE_AOI],
    [HOLD_AOI, RELEASE_AOI],
    [HOLD_AOI, PRESS_AOI, RELEASE_AOI, RELEASE_AOI],
    [HOLD_AOI, PRESS_AOI, RELEASE_BOTH],
    [PRESS_AOI, { action: "press", ...AOI_ATTACK, playerId: "ren" }],
    [{ action: "resendDecisive" }],
    [{ action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" }],
  ];

  cases.forEach((steps) => {
    const problems = stepProblemsAfter(steps.slice(0, -1), steps.slice(-1));
    assert.deepEqual(problems, procedureProblemsOf(steps));
    assert.equal(problems.length, 1, JSON.stringify(steps));
  });
});

test("E2 の手順は、どこで区切って続けても問題にならない", () => {
  const { steps } = E2_LAST_HIT.procedure;

  steps.forEach((step, index) => {
    assert.deepEqual(stepProblemsAfter(steps.slice(0, index), [step]), []);
  });
  assert.deepEqual(stepProblemsAfter([], []), []);
});

test("保留点は、仕掛けてから解放するまでのあいだだけ読める", () => {
  assert.equal(armedHoldPointOf([], AOI_ATTACK_ID), undefined);
  assert.equal(armedHoldPointOf([HOLD_AOI], AOI_ATTACK_ID), "beforeAcceptance");
  assert.equal(armedHoldPointOf([HOLD_AOI], REN_ATTACK_ID), undefined);
  assert.equal(armedHoldPointOf([HOLD_AOI, PRESS_AOI], AOI_ATTACK_ID), "beforeAcceptance");
  assert.equal(armedHoldPointOf([HOLD_AOI, PRESS_AOI, RELEASE_AOI], AOI_ATTACK_ID), undefined);
  assert.equal(
    armedHoldPointOf([HOLD_AOI, HOLD_REN, PRESS_AOI, PRESS_REN, RELEASE_BOTH], REN_ATTACK_ID),
    undefined,
  );
  assert.equal(armedHoldPointOf([PRESS_AOI], AOI_ATTACK_ID), undefined);
});

test("押された攻撃は、その攻撃ID で最後に押した内容で読める", () => {
  const heavier: ExperimentStep = { action: "press", ...AOI_ATTACK, damage: 2 };

  assert.equal(pressedAttackOf([], AOI_ATTACK_ID), undefined);
  assert.equal(pressedAttackOf([HOLD_AOI], AOI_ATTACK_ID), undefined);
  assert.deepEqual(pressedAttackOf([HOLD_AOI, PRESS_AOI, PRESS_REN], AOI_ATTACK_ID), AOI_ATTACK);
  assert.deepEqual(pressedAttackOf([PRESS_AOI, PRESS_REN], REN_ATTACK_ID), REN_ATTACK);
  assert.deepEqual(pressedAttackOf([PRESS_AOI, heavier], AOI_ATTACK_ID), {
    ...AOI_ATTACK,
    damage: 2,
  });
});
