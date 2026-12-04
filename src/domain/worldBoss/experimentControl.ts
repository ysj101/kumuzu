import { z } from "zod";
import { attackIdSchema, type RunId } from "./attack.ts";
import { submitAttackResponseSchema } from "./attackSubmission.ts";
import { bossStateSchema, confirmedSnapshotSchema } from "./bossState.ts";
import { experimentStepSchema, holdPointSchema } from "./experimentProcedure.ts";
import { observationLogSchema } from "./observationEvent.ts";
import { playerIdSchema } from "./player.ts";
import { runPathOf, worldBossRunSchema } from "./run.ts";
import { terminalDisplaySchema } from "./terminalDisplay.ts";

export const experimentPathOf = (runId: RunId): string => `${runPathOf(runId)}/experiment`;
export const holdsPathOf = (runId: RunId): string => `${experimentPathOf(runId)}/holds`;
export const pressesPathOf = (runId: RunId): string => `${experimentPathOf(runId)}/presses`;
export const releasesPathOf = (runId: RunId): string => `${experimentPathOf(runId)}/releases`;
export const decisiveResendsPathOf = (runId: RunId): string =>
  `${experimentPathOf(runId)}/decisive-resends`;
export const procedurePathOf = (runId: RunId): string => `${experimentPathOf(runId)}/procedure`;
export const workerPathOf = (runId: RunId): string => `${experimentPathOf(runId)}/worker`;
export const workerStopPathOf = (runId: RunId): string => `${workerPathOf(runId)}/stop`;
export const workerResumePathOf = (runId: RunId): string => `${workerPathOf(runId)}/resume`;

export const holdAttackRequestSchema = z.object({
  attackId: attackIdSchema,
  holdPoint: holdPointSchema,
});
export type HoldAttackRequest = z.infer<typeof holdAttackRequestSchema>;

// 一つなら解放、二つ以上なら同時解放
export const releaseAttacksRequestSchema = z.object({ attackIds: z.array(attackIdSchema).min(1) });
export type ReleaseAttacksRequest = z.infer<typeof releaseAttacksRequestSchema>;

// 手順の規則に反するので、実験装置は何も行っていない
export const refusedSchema = z.object({
  status: z.literal("refused"),
  problems: z.array(z.string().min(1)).min(1),
});
export type RefusedOperation = z.infer<typeof refusedSchema>;

const holdArmedSchema = z.object({
  status: z.literal("holdArmed"),
  attackId: attackIdSchema,
  holdPoint: holdPointSchema,
});

// 受付に届けずに止めている。端末は送信中のまま
const heldSchema = z.object({
  status: z.literal("held"),
  attackId: attackIdSchema,
  holdPoint: holdPointSchema,
});

export const holdAttackResponseSchema = z.discriminatedUnion("status", [
  holdArmedSchema,
  refusedSchema,
]);
export type HoldAttackResponse = z.infer<typeof holdAttackResponseSchema>;

export const pressAttackResponseSchema = z.discriminatedUnion("status", [
  heldSchema,
  submitAttackResponseSchema,
  refusedSchema,
]);
export type PressAttackResponse = z.infer<typeof pressAttackResponseSchema>;

// 解放した攻撃を受付に届けた結果。response は保留されない押下の応答と同じ形
const releasedDeliverySchema = z.object({
  attackId: attackIdSchema,
  playerId: playerIdSchema,
  response: submitAttackResponseSchema,
});
export type ReleasedDelivery = z.infer<typeof releasedDeliverySchema>;

const releasedSchema = z.object({
  status: z.literal("released"),
  deliveries: z.array(releasedDeliverySchema).min(1),
});

export const releaseAttacksResponseSchema = z.discriminatedUnion("status", [
  releasedSchema,
  refusedSchema,
]);
export type ReleaseAttacksResponse = z.infer<typeof releaseAttacksResponseSchema>;

const observationRecordedSchema = z.object({
  status: z.literal("observationRecorded"),
  sequence: z.int().positive(),
});

const awaitTimedOutSchema = z.object({
  status: z.literal("awaitTimedOut"),
  reason: z.string().min(1),
});

export const notApplicableSchema = z.object({
  status: z.literal("notApplicable"),
  reason: z.string().min(1),
});

export const confirmedStateReadSchema = z.object({
  status: z.literal("confirmedStateRead"),
  confirmed: confirmedSnapshotSchema,
});

// 止めたあとは、再開するまで集計ワーカーはキューを受信しない
const workerStoppedSchema = z.object({ status: z.literal("workerStopped") });

const workerResumedSchema = z.object({ status: z.literal("workerResumed") });

// notApplicable は、集計ワーカーを通らない構成の実行。何も止めず、観測も残さない
export const workerControlResponseSchema = z.discriminatedUnion("status", [
  workerStoppedSchema,
  workerResumedSchema,
  notApplicableSchema,
  refusedSchema,
]);
export type WorkerControlResponse = z.infer<typeof workerControlResponseSchema>;

export const tallyWorkerStateSchema = z.enum(["running", "stopped"]);
export type TallyWorkerState = z.infer<typeof tallyWorkerStateSchema>;

export const TALLY_WORKER_STATE_LABEL: Record<TallyWorkerState, string> = {
  running: "稼働中",
  stopped: "停止中",
};

// lastTrouble は、集計ワーカーが最後に出会った問題（受信の失敗、読めないメッセージの破棄など）。
// 受信した攻撃を問題なく確定した一巡で消える。無ければ null
export const workerStatusResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("read"),
    state: tallyWorkerStateSchema,
    lastTrouble: z.string().min(1).nullable(),
  }),
  notApplicableSchema,
]);
export type WorkerStatusResponse = z.infer<typeof workerStatusResponseSchema>;

// displays は、確定状態を読み直した端末それぞれの、読み直したあとの表示
export const terminalsRefreshedSchema = z.object({
  status: z.literal("terminalsRefreshed"),
  displays: z.array(terminalDisplaySchema).min(1),
});

export const notificationHoldArmedSchema = z.object({
  status: z.literal("notificationHoldArmed"),
  playerId: playerIdSchema,
});

// deliveredUpdates は、溜まっていた通知。溜まった順に届けた。display は、届けたあとのその端末の表示
export const notificationsReleasedSchema = z.object({
  status: z.literal("notificationsReleased"),
  playerId: playerIdSchema,
  deliveredUpdates: z.array(bossStateSchema),
  display: terminalDisplaySchema,
});

export const stepResultSchema = z.discriminatedUnion("status", [
  holdArmedSchema,
  heldSchema,
  submitAttackResponseSchema,
  releasedSchema,
  observationRecordedSchema,
  awaitTimedOutSchema,
  notApplicableSchema,
  confirmedStateReadSchema,
  workerStoppedSchema,
  workerResumedSchema,
  terminalsRefreshedSchema,
  notificationHoldArmedSchema,
  notificationsReleasedSchema,
  refusedSchema,
]);
export type StepResult = z.infer<typeof stepResultSchema>;

export const stepReportSchema = z.object({ step: experimentStepSchema, result: stepResultSchema });
export type StepReport = z.infer<typeof stepReportSchema>;

// stopped の reports は止まった手順までを含む。refused は一つも実行していない
export const procedureRunResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("completed"), reports: z.array(stepReportSchema) }),
  z.object({
    status: z.literal("stopped"),
    reports: z.array(stepReportSchema).min(1),
    reason: z.string().min(1),
  }),
  refusedSchema,
]);
export type ProcedureRunResponse = z.infer<typeof procedureRunResponseSchema>;

// executedSteps と run.initialHp を合わせると、別の実行にそのまま流し直せる手順になる。
// stepStartSequences は、各手順を始めた時点で記録済みだった最後の観測番号（まだ無ければ 0）。executedSteps と同じ並び
export const experimentRecordResponseSchema = z.object({
  status: z.literal("read"),
  run: worldBossRunSchema,
  executedSteps: z.array(experimentStepSchema),
  stepStartSequences: z.array(z.int().nonnegative()),
  observations: observationLogSchema,
});
export type ExperimentRecordResponse = z.infer<typeof experimentRecordResponseSchema>;
