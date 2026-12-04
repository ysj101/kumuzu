import { z } from "zod";
import { attackIdSchema, type RunId } from "./attack.ts";
import { submitAttackResponseSchema } from "./attackSubmission.ts";
import { confirmedSnapshotSchema } from "./bossState.ts";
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

const notApplicableSchema = z.object({
  status: z.literal("notApplicable"),
  reason: z.string().min(1),
});

export const confirmedStateReadSchema = z.object({
  status: z.literal("confirmedStateRead"),
  confirmed: confirmedSnapshotSchema,
});

// displays は、確定状態を読み直した端末それぞれの、読み直したあとの表示
export const terminalsRefreshedSchema = z.object({
  status: z.literal("terminalsRefreshed"),
  displays: z.array(terminalDisplaySchema).min(1),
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
  terminalsRefreshedSchema,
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

// executedSteps と run.initialHp を合わせると、別の実行にそのまま流し直せる手順になる
export const experimentRecordResponseSchema = z.object({
  status: z.literal("read"),
  run: worldBossRunSchema,
  executedSteps: z.array(experimentStepSchema),
  observations: observationLogSchema,
});
export type ExperimentRecordResponse = z.infer<typeof experimentRecordResponseSchema>;
