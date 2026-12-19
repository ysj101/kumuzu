import assert from "node:assert/strict";
import { test } from "node:test";
import { attackProgressesOf } from "../src/domain/worldBoss/attackProgress.ts";
import { submitAttackResponseSchema } from "../src/domain/worldBoss/attackSubmission.ts";
import {
  stepResultSchema,
  workerControlResponseSchema,
  workerStatusResponseSchema,
} from "../src/domain/worldBoss/experimentControl.ts";
import { experimentScenarioSchema } from "../src/domain/worldBoss/experimentExpectation.ts";
import { experimentGuideOf } from "../src/domain/worldBoss/experimentGuide.ts";
import { EXPERIMENT_ACTION_LABEL } from "../src/domain/worldBoss/experimentProcedure.ts";
import {
  observationEventSchema,
  observationLogSchema,
} from "../src/domain/worldBoss/observationEvent.ts";
import { historyRowsOf, provenanceOf } from "../src/domain/worldBoss/observationHistory.ts";
import { attackOrdersOf } from "../src/domain/worldBoss/observationOrder.ts";
import { haltReasonOf } from "../src/domain/worldBoss/procedureHalt.ts";
import {
  AOI_ATTACK_ID,
  E3_AOI_DISPLAY_WHILE_STOPPED,
  E3_CONFIRMED_WHILE_STOPPED,
  E3_REFERENCE_ASYNC_LOG,
  E3_REFERENCE_ASYNC_STEP_STATUSES,
  E3_REFERENCE_SYNC_LOG,
  E3_REFERENCE_SYNC_STEP_STATUSES,
  E3_WORKER_STOPPED,
  enqueued,
  workerSwitched,
} from "./world_boss_fixtures.ts";

const accepts = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  assert.equal(schema.safeParse(value).success, true, JSON.stringify(value));
const rejects = (schema: { safeParse: (value: unknown) => { success: boolean } }, value: unknown) =>
  assert.equal(schema.safeParse(value).success, false, JSON.stringify(value));

const SWITCH_POINTS: ("workerStopped" | "workerResumed")[] = ["workerStopped", "workerResumed"];

const sequenceOf = (point: string): number => {
  const event = E3_REFERENCE_ASYNC_LOG.find((candidate) => candidate.point === point);
  assert.ok(event, point);
  return event.sequence;
};

test("E3 の手順、期待、観測記録は契約に適合し、両方の参照構成に期待がある", () => {
  assert.deepEqual(experimentScenarioSchema.parse(E3_WORKER_STOPPED), E3_WORKER_STOPPED);
  assert.deepEqual(observationLogSchema.parse(E3_REFERENCE_ASYNC_LOG), E3_REFERENCE_ASYNC_LOG);
  assert.deepEqual(observationLogSchema.parse(E3_REFERENCE_SYNC_LOG), E3_REFERENCE_SYNC_LOG);
  assert.deepEqual(
    E3_WORKER_STOPPED.expectations.map((expectation) => expectation.configuration),
    ["referenceAsync", "referenceSync"],
  );
});

test("E3 は HP3 で、受信前に集計ワーカーを止め、1 回攻撃して観察し、再開して確定を待つ", () => {
  assert.equal(E3_WORKER_STOPPED.procedure.initialHp, 3);
  assert.deepEqual(
    E3_WORKER_STOPPED.procedure.steps.map((step) => step.action),
    ["stopWorker", "press", "observe", "resumeWorker", "awaitObservation", "observe"],
  );
  assert.equal(E3_REFERENCE_ASYNC_STEP_STATUSES.length, E3_WORKER_STOPPED.procedure.steps.length);
  assert.equal(E3_REFERENCE_SYNC_STEP_STATUSES.length, E3_WORKER_STOPPED.procedure.steps.length);
  E3_WORKER_STOPPED.procedure.steps.forEach((step) => {
    assert.notEqual(EXPERIMENT_ACTION_LABEL[step.action], "");
  });
});

test("E3 の非同期の記録は、停止中に端末が受付済み・DB が HP3 で、確定は再開のあとに来る", () => {
  const readsInOrder = E3_REFERENCE_ASYNC_LOG.flatMap((event) =>
    event.point === "confirmedStateRead" && event.outcome.status === "observed"
      ? [event.outcome.response.boss.confirmedHp]
      : [],
  );
  const display = E3_REFERENCE_ASYNC_LOG.find((event) => event.point === "terminalReflected");

  assert.deepEqual(readsInOrder, [3, 2]);
  assert.deepEqual(display?.outcome, {
    status: "observed",
    response: E3_AOI_DISPLAY_WHILE_STOPPED,
  });
  assert.deepEqual(E3_AOI_DISPLAY_WHILE_STOPPED.attacks, [
    { attackId: AOI_ATTACK_ID, status: "accepted" },
  ]);
  assert.equal(E3_CONFIRMED_WHILE_STOPPED.boss.confirmedHp, 3);
  assert.ok(sequenceOf("workerStopped") < sequenceOf("pressed"));
  assert.ok(sequenceOf("enqueued") < sequenceOf("workerResumed"));
  assert.ok(sequenceOf("workerResumed") < sequenceOf("confirmed"));
});

test("受付順は、同期でも非同期でも受付に届いた順で、キューへの登録や集計ワーカーの操作では変わらない", () => {
  const expected = {
    pressed: [AOI_ATTACK_ID],
    accepted: [AOI_ATTACK_ID],
    confirmed: [AOI_ATTACK_ID],
  };

  assert.deepEqual(attackOrdersOf(E3_REFERENCE_ASYNC_LOG), expected);
  assert.deepEqual(attackOrdersOf(E3_REFERENCE_SYNC_LOG), expected);
  assert.deepEqual(
    E3_REFERENCE_ASYNC_LOG.filter((event) => event.point === "accepted").map(
      (event) => event.source,
    ),
    ["reception"],
  );
});

test("攻撃の経過は、キューへの登録を出所 SQS の段として含み、集計ワーカーの操作は含まない", () => {
  const [progress, ...others] = attackProgressesOf(E3_REFERENCE_ASYNC_LOG);

  assert.deepEqual(others, []);
  assert.deepEqual(
    progress?.stages.map((stage) => [stage.point, stage.source, stage.status]),
    [
      ["pressed", "terminal", "observed"],
      ["accepted", "reception", "observed"],
      ["enqueued", "sqs", "observed"],
      ["confirmed", "database", "observed"],
    ],
  );
  assert.equal(progress?.result?.confirmedHp, 2);
});

test("キューへの登録の観測は MessageId を持ち、失敗も残せる", () => {
  const event = { ...enqueued(AOI_ATTACK_ID, "aoi", "message-1"), runId: "run-1", sequence: 1 };

  accepts(observationEventSchema, event);
  accepts(observationEventSchema, {
    ...event,
    source: "reception",
    outcome: { status: "failed", reason: "キューが応答しません" },
  });
  rejects(observationEventSchema, { ...event, outcome: { status: "observed", response: null } });
  rejects(observationEventSchema, {
    ...event,
    outcome: { status: "observed", response: { messageId: "" } },
  });
  rejects(observationEventSchema, { ...event, attackId: null });
});

test("集計ワーカーの停止と再開の観測は、攻撃にも端末にも結び付かない", () => {
  for (const point of SWITCH_POINTS) {
    const event = { ...workerSwitched(point), runId: "run-1", sequence: 1 };

    accepts(observationEventSchema, event);
    rejects(observationEventSchema, { ...event, attackId: AOI_ATTACK_ID });
    rejects(observationEventSchema, { ...event, terminalPlayerId: "aoi" });
    rejects(observationEventSchema, { ...event, outcome: { status: "observed" } });
  }
});

test("攻撃の応答は、確定・受付済み・失敗を区別し、受付済みは MessageId を持つ", () => {
  const acceptedResponse = { status: "accepted", attackId: AOI_ATTACK_ID, messageId: "message-1" };

  accepts(submitAttackResponseSchema, acceptedResponse);
  accepts(stepResultSchema, acceptedResponse);
  rejects(submitAttackResponseSchema, { ...acceptedResponse, messageId: "" });
  rejects(submitAttackResponseSchema, { status: "accepted", attackId: AOI_ATTACK_ID });
  rejects(submitAttackResponseSchema, { ...acceptedResponse, attackId: "" });
});

test("集計ワーカーの操作と状態の応答は、適用不能に理由を求める", () => {
  accepts(workerControlResponseSchema, { status: "workerStopped" });
  accepts(workerControlResponseSchema, { status: "workerResumed" });
  accepts(workerControlResponseSchema, { status: "notApplicable", reason: "同期の構成" });
  rejects(workerControlResponseSchema, { status: "notApplicable" });
  rejects(workerControlResponseSchema, { status: "paused" });
  accepts(workerStatusResponseSchema, { status: "read", state: "stopped", lastTrouble: null });
  accepts(workerStatusResponseSchema, { status: "read", state: "running", lastTrouble: "x" });
  rejects(workerStatusResponseSchema, { status: "read", state: "ended", lastTrouble: null });
  rejects(workerStatusResponseSchema, { status: "read", state: "running", lastTrouble: "" });
});

test("受付済み・停止・再開・適用不能の結果では、手順は止まらない", () => {
  const press = E3_WORKER_STOPPED.procedure.steps[1];
  assert.ok(press);

  assert.equal(
    haltReasonOf({
      step: press,
      result: { status: "accepted", attackId: AOI_ATTACK_ID, messageId: "message-1" },
    }),
    null,
  );
  assert.equal(
    haltReasonOf({ step: { action: "stopWorker" }, result: { status: "workerStopped" } }),
    null,
  );
  assert.equal(
    haltReasonOf({
      step: { action: "resumeWorker" },
      result: { status: "notApplicable", reason: "同期の構成" },
    }),
    null,
  );
  assert.match(
    haltReasonOf({
      step: { action: "stopWorker" },
      result: { status: "refused", problems: ["集計ワーカーはすでに停止しています"] },
    }) ?? "",
    /手順「集計ワーカーの停止」で止まりました: 集計ワーカーはすでに停止しています/,
  );
  assert.equal(
    haltReasonOf({
      step: { action: "release", attackId: AOI_ATTACK_ID },
      result: {
        status: "released",
        deliveries: [
          {
            attackId: AOI_ATTACK_ID,
            playerId: "aoi",
            response: { status: "accepted", attackId: AOI_ATTACK_ID, messageId: "message-1" },
          },
        ],
      },
    }),
    null,
  );
});

test("履歴は、SQS への送信成功と、実験装置による集計ワーカーの停止・再開を、出所の文言で区別する", () => {
  const rows = historyRowsOf(E3_REFERENCE_ASYNC_LOG);

  assert.deepEqual(
    rows.map((row) => row.provenance),
    [
      "実験装置で集計ワーカーを停止",
      "端末で押下",
      "Lambda（受付）に到達",
      "SQS への送信成功",
      "端末に表示",
      "DB で確認",
      "実験装置で集計ワーカーを再開",
      "DB で確認",
      "DB で確認",
    ],
  );
  assert.equal(rows.find((row) => row.point === "enqueued")?.detail, "MessageId message-aoi-1");
  assert.equal(provenanceOf("reception", "enqueued", "failed"), "Lambda（受付）で失敗");
});

test("案内は、集計ワーカーの停止と再開を区画の操作として示し、観測記録から済みを判定する", () => {
  const { steps } = E3_WORKER_STOPPED.procedure;
  const notStarted = experimentGuideOf(steps, { executedSteps: [], observations: [] });
  const stoppedOnly = experimentGuideOf(steps, {
    executedSteps: steps.slice(0, 1),
    observations: E3_REFERENCE_ASYNC_LOG.slice(0, 1),
  });
  const finished = experimentGuideOf(steps, {
    executedSteps: steps,
    observations: E3_REFERENCE_ASYNC_LOG,
  });

  assert.match(notStarted.steps[0]?.instruction ?? "", /「集計ワーカーを停止」を押す/);
  assert.ok(notStarted.steps.some((step) => /「集計ワーカーを再開」を押す/.test(step.instruction)));
  assert.equal(notStarted.nextStepIndex, 0);
  assert.equal(stoppedOnly.nextStepIndex, 1);
  assert.equal(finished.nextStepIndex, null);
});
