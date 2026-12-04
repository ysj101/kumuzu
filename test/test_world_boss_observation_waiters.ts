import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import type { ObservationEvent } from "../src/domain/worldBoss/observationEvent.ts";
import { createObservationRecorder } from "../src/runner/worldBoss/observationRecorder.ts";
import { AOI_ATTACK_ID, REN_ATTACK_ID, accepted, pressed } from "./world_boss_fixtures.ts";

const WAIT_LIMIT_MS = 5_000;

const isAcceptedOf =
  (attackId: string) =>
  (event: ObservationEvent): boolean =>
    event.point === "accepted" && event.attackId === attackId;

// 待ちが終わったかどうかを、時間を置かずに確かめるための目印
const settlementOf = (waiting: Promise<unknown>): { settled: boolean } => {
  const settlement = { settled: false };
  void waiting.then(() => {
    settlement.settled = true;
  });
  return settlement;
};

test("記録済みの観測は、待たずに返る", async () => {
  const recorder = createObservationRecorder();
  recorder.record("run-1", pressed(AOI_ATTACK_ID, "aoi"));
  const recorded = recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));

  const found = await recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS);

  assert.deepEqual(found, recorded);
});

test("まだ無い観測は、合う観測が記録されたときに起こされ、合わない観測や別の実行では起きない", async () => {
  const recorder = createObservationRecorder();
  const waiting = recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS);
  const settlement = settlementOf(waiting);

  recorder.record("run-1", pressed(AOI_ATTACK_ID, "aoi"));
  recorder.record("run-1", accepted(REN_ATTACK_ID, "ren"));
  recorder.record("run-2", accepted(AOI_ATTACK_ID, "aoi"));
  await nextTurn();
  assert.equal(settlement.settled, false);

  const recorded = recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));

  assert.deepEqual(await waiting, recorded);
  assert.equal(recorded.sequence, 3);
});

test("同じ観測を待つ待ち手は、全員が起こされる", async () => {
  const recorder = createObservationRecorder();
  const waitings = [
    recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS),
    recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS),
  ];

  const recorded = recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));

  assert.deepEqual(await Promise.all(waitings), [recorded, recorded]);
});

test("上限まで現れない観測は undefined になり、上限の手前では待ち続ける。時間切れのあとの記録は誰も起こさない", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const recorder = createObservationRecorder();
  const waiting = recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS);
  const settlement = settlementOf(waiting);

  context.mock.timers.tick(WAIT_LIMIT_MS - 1);
  await nextTurn();
  assert.equal(settlement.settled, false);
  context.mock.timers.tick(1);

  assert.equal(await waiting, undefined);
  assert.equal(recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi")).sequence, 1);
});

test("起こされた待ち手は時間切れを残さず、上限を過ぎても結果は変わらない", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const recorder = createObservationRecorder();
  const waiting = recorder.whenRecorded("run-1", isAcceptedOf(AOI_ATTACK_ID), WAIT_LIMIT_MS);

  const recorded = recorder.record("run-1", accepted(AOI_ATTACK_ID, "aoi"));
  context.mock.timers.tick(WAIT_LIMIT_MS);

  assert.deepEqual(await waiting, recorded);
});
