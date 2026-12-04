import assert from "node:assert/strict";
import { test } from "node:test";
import {
  attackProgressSchema,
  attackProgressesOf,
} from "../src/domain/worldBoss/attackProgress.ts";
import type { SubmitAttackResponse } from "../src/domain/worldBoss/attackSubmission.ts";
import type { ReleasedDelivery, StepReport } from "../src/domain/worldBoss/experimentControl.ts";
import {
  OBSERVATION_POINT_LABEL,
  OBSERVATION_SOURCE_LABEL,
} from "../src/domain/worldBoss/observationPoint.ts";
import { haltReasonOf } from "../src/domain/worldBoss/procedureHalt.ts";
import { runFailureReasonOf } from "../src/domain/worldBoss/runFailureReason.ts";
import { PRESS_AOI } from "./world_boss_experiment_harness.ts";
import {
  AOI_ATTACK_ID,
  E1_REFERENCE_SYNC_LOG,
  E2_REFERENCE_SYNC_LOG,
  REN_ATTACK_ID,
  accepted,
  failedAcceptance,
  held,
  observationLogOf,
  pressed,
  released,
} from "./world_boss_fixtures.ts";

test("E2 の観測記録から、アオイが先に押して保留され、レンのあとで解放されて不成立になった経過を読める", () => {
  const [aoi, ren, ...others] = attackProgressesOf(E2_REFERENCE_SYNC_LOG);

  assert.deepEqual(others, []);
  assert.deepEqual(
    aoi?.stages.map((stage) => [stage.sequence, stage.point, stage.source]),
    [
      [1, "pressed", "terminal"],
      [2, "held", "experimentRig"],
      [8, "released", "experimentRig"],
      [9, "accepted", "reception"],
      [10, "confirmed", "database"],
    ],
  );
  assert.deepEqual(
    ren?.stages.map((stage) => [stage.sequence, stage.point]),
    [
      [4, "pressed"],
      [5, "accepted"],
      [6, "confirmed"],
    ],
  );
  assert.deepEqual(
    [aoi?.playerId, aoi?.heldNow, aoi?.result?.outcome],
    ["aoi", false, "rejectedAfterDefeat"],
  );
  assert.deepEqual(
    [ren?.playerId, ren?.heldNow, ren?.result?.outcome],
    ["ren", false, "hitConfirmed"],
  );
});

test("保留の観測は「実験装置で保留」と読める", () => {
  const [aoi] = attackProgressesOf(E2_REFERENCE_SYNC_LOG);
  const heldStage = aoi?.stages.find((stage) => stage.point === "held");

  assert.ok(heldStage);
  assert.equal(
    `${OBSERVATION_SOURCE_LABEL[heldStage.source]}で${OBSERVATION_POINT_LABEL[heldStage.point]}`,
    "実験装置で保留",
  );
});

test("保留されたまま解放されていない攻撃は、保留中で結果が無い", () => {
  const log = observationLogOf("run-held", [
    pressed(AOI_ATTACK_ID, "aoi"),
    held(AOI_ATTACK_ID, "aoi"),
    pressed(AOI_ATTACK_ID, "aoi"),
  ]);

  const [aoi] = attackProgressesOf(log);

  assert.equal(aoi?.heldNow, true);
  assert.equal(aoi?.result, null);
  assert.deepEqual(
    aoi?.stages.map((stage) => stage.point),
    ["pressed", "held", "pressed"],
  );
  assert.equal(attackProgressSchema.safeParse(aoi).success, true);
});

test("再送や失敗の観測も経過に残り、結果は最初に確定したもののまま変わらない", () => {
  const [first] = attackProgressesOf(E1_REFERENCE_SYNC_LOG);
  const resent = observationLogOf("run-e1", [
    ...E1_REFERENCE_SYNC_LOG,
    pressed(AOI_ATTACK_ID, "aoi"),
    failedAcceptance(AOI_ATTACK_ID, "aoi"),
  ]);

  const [aoi] = attackProgressesOf(resent);

  assert.deepEqual(aoi?.result, first?.result);
  assert.deepEqual(
    aoi?.stages.map((stage) => [stage.point, stage.status]),
    [
      ["pressed", "observed"],
      ["accepted", "observed"],
      ["confirmed", "observed"],
      ["pressed", "observed"],
      ["accepted", "failed"],
    ],
  );
});

test("経過は観測番号の順で読み、配列の並びには頼らない。攻撃の無い記録では空", () => {
  const log = observationLogOf("run-order", [
    pressed(REN_ATTACK_ID, "ren"),
    pressed(AOI_ATTACK_ID, "aoi"),
    held(AOI_ATTACK_ID, "aoi"),
    released(AOI_ATTACK_ID, "aoi"),
    accepted(AOI_ATTACK_ID, "aoi"),
  ]);

  const progresses = attackProgressesOf(log.toReversed());

  assert.deepEqual(
    progresses.map((progress) => progress.attackId),
    [REN_ATTACK_ID, AOI_ATTACK_ID],
  );
  assert.deepEqual(
    progresses[1]?.stages.map((stage) => stage.sequence),
    [2, 3, 4, 5],
  );
  assert.deepEqual(attackProgressesOf([]), []);
});

const reportOf = (result: StepReport["result"]): StepReport => ({ step: PRESS_AOI, result });

test("進める結果では止まらず、拒否・時間切れ・失敗・届けられなかった解放では理由つきで止まる", () => {
  const unreachable: SubmitAttackResponse = {
    status: "emulatorUnreachable",
    reason: "起動していません",
    retryCommand: "pnpm emulator:start",
  };
  const [aoi] = attackProgressesOf(E1_REFERENCE_SYNC_LOG);
  assert.ok(aoi?.result);
  const confirmed: SubmitAttackResponse = {
    status: "confirmed",
    result: aoi.result,
    newlyConfirmed: true,
  };
  const deliveryOf = (response: SubmitAttackResponse): ReleasedDelivery => ({
    attackId: AOI_ATTACK_ID,
    playerId: "aoi",
    response,
  });

  assert.equal(
    haltReasonOf(
      reportOf({ status: "held", attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" }),
    ),
    null,
  );
  assert.equal(haltReasonOf(reportOf(confirmed)), null);
  assert.equal(haltReasonOf(reportOf({ status: "notApplicable", reason: "未対応" })), null);
  assert.equal(
    haltReasonOf(reportOf({ status: "released", deliveries: [deliveryOf(confirmed)] })),
    null,
  );
  assert.equal(
    haltReasonOf(reportOf({ status: "refused", problems: ["一つ目", "二つ目"] })),
    "手順「押下」で止まりました: 一つ目、二つ目",
  );
  assert.match(
    String(haltReasonOf(reportOf({ status: "awaitTimedOut", reason: "記録されませんでした" }))),
    /押下.*記録されませんでした/,
  );
  assert.match(String(haltReasonOf(reportOf({ status: "failed", reason: "壊れた" }))), /壊れた/);
  assert.match(String(haltReasonOf(reportOf(unreachable))), /AWS Emulator に接続できません/);
  assert.match(
    String(
      haltReasonOf(
        reportOf({
          status: "released",
          deliveries: [deliveryOf(confirmed), deliveryOf(unreachable)],
        }),
      ),
    ),
    new RegExp(`${AOI_ATTACK_ID}.*起動していません`),
  );
  assert.equal(runFailureReasonOf({ status: "failed", reason: "壊れた" }), "壊れた");
});
