import assert from "node:assert/strict";
import { test } from "node:test";
import { observationLogSchema } from "../src/domain/worldBoss/observationEvent.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import {
  AOI_ATTACK_ID,
  REN_ATTACK_ID,
  accepted,
  failedAcceptance,
  pressed,
  type UnnumberedEvent,
} from "./world_boss_fixtures.ts";

const failedAcceptanceWith = (attackId: string, reason: string): UnnumberedEvent => ({
  point: "accepted",
  source: "reception",
  attackId,
  terminalPlayerId: "aoi",
  outcome: { status: "failed", reason },
});

test("観測は、実行の中で 1 から順に増える観測番号を付けて記録される", () => {
  const recorder = createObservationRecorder();

  const first = recorder.record("run-1", pressed(AOI_ATTACK_ID, "aoi"));
  const second = recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));

  assert.deepEqual(first, { ...pressed(AOI_ATTACK_ID, "aoi"), runId: "run-1", sequence: 1 });
  assert.equal(second.sequence, 2);
  assert.deepEqual(recorder.read("run-1"), [first, second]);
  assert.deepEqual(observationLogSchema.parse(recorder.read("run-1")), [first, second]);
});

test("観測番号と記録は実行ごとに分かれる", () => {
  const recorder = createObservationRecorder();

  recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));
  recorder.record("run-1", accepted(REN_ATTACK_ID, "ren"));
  const other = recorder.record("run-2", accepted(REN_ATTACK_ID, "ren"));

  assert.equal(other.sequence, 1);
  assert.deepEqual(
    recorder.read("run-1").map((event) => event.sequence),
    [1, 2],
  );
  assert.deepEqual(recorder.read("run-2"), [other]);
});

test("記録の無い実行の観測記録は空で、読み出した配列を書き換えても記録は変わらない", () => {
  const recorder = createObservationRecorder();
  recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));

  recorder.read("run-1").pop();

  assert.deepEqual(recorder.read("run-unknown"), []);
  assert.equal(recorder.read("run-1").length, 1);
});

test("失敗した観測も、理由つきで同じ記録に番号を付けて残る", () => {
  const recorder = createObservationRecorder();

  const failed = recorder.record("run-1", failedAcceptance(AOI_ATTACK_ID, "aoi"));

  assert.deepEqual(failed.outcome, { status: "failed", reason: "接続できません" });
  assert.equal(failed.sequence, 1);
});

test("契約に合わない観測は、実行ID を含むエラーで拒否し、番号を使わない", () => {
  const recorder = createObservationRecorder();
  const withoutAttackId = failedAcceptanceWith("", "接続できません");
  const withoutReason = failedAcceptanceWith(AOI_ATTACK_ID, "");

  assert.throws(() => recorder.record("run-1", withoutAttackId), /run-1/);
  assert.throws(() => recorder.record("run-1", withoutReason), /run-1/);
  assert.throws(() => recorder.record("", accepted(AOI_ATTACK_ID, "aoi")), /記録できません/);

  assert.deepEqual(recorder.read("run-1"), []);
  assert.equal(recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi")).sequence, 1);
});
