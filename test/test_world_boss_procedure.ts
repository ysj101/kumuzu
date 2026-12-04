import assert from "node:assert/strict";
import { test } from "node:test";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import {
  EXPERIMENT_ACTION_LABEL,
  experimentProcedureSchema,
  procedureProblemsOf,
} from "../src/domain/worldBoss/experimentProcedure.ts";
import type { ExperimentStep } from "../src/domain/worldBoss/experimentProcedure.ts";
import {
  AOI_ATTACK_ID,
  E1_NORMAL,
  E2_LAST_HIT,
  E3_WORKER_STOPPED,
  E5_SIMULTANEOUS_AND_RESEND,
  REN_ATTACK_ID,
} from "./world_boss_fixtures.ts";

const PRESS_AOI: ExperimentStep = {
  action: "press",
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
};
const PRESS_REN: ExperimentStep = { ...PRESS_AOI, attackId: REN_ATTACK_ID, playerId: "ren" };
const HOLD_AOI: ExperimentStep = {
  action: "hold",
  attackId: AOI_ATTACK_ID,
  holdPoint: "beforeAcceptance",
};
const HOLD_REN: ExperimentStep = { ...HOLD_AOI, attackId: REN_ATTACK_ID };
const RELEASE_AOI: ExperimentStep = { action: "release", attackId: AOI_ATTACK_ID };
const RELEASE_BOTH: ExperimentStep = {
  action: "releaseTogether",
  attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID],
};

const isValidProcedure = (steps: unknown): boolean =>
  experimentProcedureSchema.safeParse({ initialHp: 1, steps }).success;

test("E1、E2、E5 の手順に問題はない", () => {
  assert.deepEqual(procedureProblemsOf(E1_NORMAL.procedure.steps), []);
  assert.deepEqual(procedureProblemsOf(E2_LAST_HIT.procedure.steps), []);
  assert.deepEqual(procedureProblemsOf(E5_SIMULTANEOUS_AND_RESEND.procedure.steps), []);
});

const RESEND_DECISIVE: ExperimentStep = { action: "resendDecisive" };

test("決定打の再送は、攻撃ID を書かずに、押下のあとならどこにでも並べられる", () => {
  const steps = [PRESS_AOI, PRESS_REN, RESEND_DECISIVE, RESEND_DECISIVE];

  assert.deepEqual(procedureProblemsOf(steps), []);
  assert.equal(isValidProcedure(steps), true);
  assert.equal(EXPERIMENT_ACTION_LABEL.resendDecisive, "決定打の再送");
});

test("押下より前の決定打の再送は問題になり、攻撃ID を付けた形は読み飛ばさずに落とす", () => {
  assert.deepEqual(procedureProblemsOf([RESEND_DECISIVE, PRESS_AOI]), [
    "押下より前には決定打を再送できません",
  ]);
  assert.equal(isValidProcedure([RESEND_DECISIVE]), false);
  assert.equal(isValidProcedure([HOLD_AOI, RESEND_DECISIVE]), false);
});

test("手順のどの操作にも表示名がある", () => {
  assert.deepEqual(
    Object.values(EXPERIMENT_ACTION_LABEL).filter((label) => label === ""),
    [],
  );
});

test("保留、押下、同時解放、同じ攻撃の再送を並べられる", () => {
  const steps = [HOLD_AOI, HOLD_REN, PRESS_AOI, PRESS_REN, RELEASE_BOTH, PRESS_REN];

  assert.deepEqual(procedureProblemsOf(steps), []);
  assert.equal(isValidProcedure(steps), true);
});

test("別のプレイヤーが同じ攻撃ID を押す手順は問題になる", () => {
  const steps = [PRESS_AOI, { ...PRESS_REN, attackId: AOI_ATTACK_ID }];

  assert.deepEqual(procedureProblemsOf(steps), [
    `再送は同じプレイヤーの攻撃に限ります: ${AOI_ATTACK_ID}`,
  ]);
  assert.equal(isValidProcedure(steps), false);
});

test("押下のあとの保留と、二重の保留は問題になる", () => {
  assert.deepEqual(procedureProblemsOf([PRESS_AOI, HOLD_AOI]), [
    `押下より後には保留を仕掛けられません: ${AOI_ATTACK_ID}`,
  ]);
  assert.deepEqual(procedureProblemsOf([HOLD_AOI, HOLD_AOI]), [
    `すでに保留を仕掛けています: ${AOI_ATTACK_ID}`,
  ]);
});

test("保留していない攻撃、押していない攻撃、解放済みの攻撃は解放できない", () => {
  const notReleasable = [`保留中で押下済みの攻撃だけを解放できます: ${AOI_ATTACK_ID}`];

  assert.deepEqual(procedureProblemsOf([PRESS_AOI, RELEASE_AOI]), notReleasable);
  assert.deepEqual(procedureProblemsOf([HOLD_AOI, RELEASE_AOI]), notReleasable);
  assert.deepEqual(
    procedureProblemsOf([HOLD_AOI, PRESS_AOI, RELEASE_AOI, RELEASE_AOI]),
    notReleasable,
  );
});

test("同時解放は二つ以上の別々の攻撃に限る", () => {
  const sameTwice = { action: "releaseTogether", attackIds: [AOI_ATTACK_ID, AOI_ATTACK_ID] };
  const onlyOne = { action: "releaseTogether", attackIds: [AOI_ATTACK_ID] };

  assert.equal(isValidProcedure([HOLD_AOI, PRESS_AOI, sameTwice]), false);
  assert.equal(isValidProcedure([HOLD_AOI, PRESS_AOI, onlyOne]), false);
  assert.equal(isValidProcedure([HOLD_AOI, PRESS_AOI, PRESS_REN, RELEASE_BOTH]), false);
});

test("押していない攻撃の観測は待てない", () => {
  const awaitAoi: ExperimentStep = {
    action: "awaitObservation",
    attackId: AOI_ATTACK_ID,
    point: "confirmed",
  };

  assert.deepEqual(procedureProblemsOf([PRESS_AOI, awaitAoi]), []);
  assert.deepEqual(procedureProblemsOf([awaitAoi]), [
    `押下していない攻撃の観測は待てません: ${AOI_ATTACK_ID}`,
  ]);
});

test("集計ワーカーの停止と再開は、押下の前後どこにでも交互に並べられる", () => {
  const stop: ExperimentStep = { action: "stopWorker" };
  const resume: ExperimentStep = { action: "resumeWorker" };

  assert.deepEqual(procedureProblemsOf(E3_WORKER_STOPPED.procedure.steps), []);
  assert.deepEqual(procedureProblemsOf([stop, resume, PRESS_AOI, stop, resume]), []);
  assert.deepEqual(procedureProblemsOf([PRESS_AOI, stop]), []);
});

test("停止中の停止と、停止していないときの再開は問題になる", () => {
  const stop: ExperimentStep = { action: "stopWorker" };
  const resume: ExperimentStep = { action: "resumeWorker" };

  assert.deepEqual(procedureProblemsOf([stop, stop]), ["集計ワーカーはすでに停止しています"]);
  assert.deepEqual(procedureProblemsOf([resume]), ["停止していない集計ワーカーは再開できません"]);
  assert.deepEqual(procedureProblemsOf([stop, resume, resume]), [
    "停止していない集計ワーカーは再開できません",
  ]);
  assert.equal(isValidProcedure([resume]), false);
});

test("空の手順、未知の操作、正でない初期HP は受け付けない", () => {
  assert.equal(isValidProcedure([]), false);
  assert.equal(isValidProcedure([{ action: "restartWorker" }]), false);
  assert.equal(isValidProcedure([{ ...PRESS_AOI, damage: 0 }]), false);
  assert.equal(isValidProcedure(undefined), false);
  assert.equal(
    experimentProcedureSchema.safeParse({ initialHp: 0, steps: [PRESS_AOI] }).success,
    false,
  );
  assert.equal(experimentProcedureSchema.safeParse({ steps: [PRESS_AOI] }).success, false);
});

test("手順は実行ID を持たず、JSON に保存して読み戻しても同じになる", () => {
  const restored = experimentProcedureSchema.parse(
    JSON.parse(JSON.stringify(E2_LAST_HIT.procedure)),
  );

  assert.deepEqual(restored, E2_LAST_HIT.procedure);
  assert.equal(JSON.stringify(restored).includes("runId"), false);
});
