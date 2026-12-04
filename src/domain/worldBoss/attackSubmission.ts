import { z } from "zod";
import { attackIdSchema, attackSchema, type RunId } from "./attack.ts";
import { attackResultSchema } from "./bossState.ts";
import { observationLogSchema } from "./observationEvent.ts";
import { runFailureSchema, runPathOf, worldBossRunSchema } from "./run.ts";

export const attacksPathOf = (runId: RunId): string => `${runPathOf(runId)}/attacks`;

export const observationsPathOf = (runId: RunId): string => `${runPathOf(runId)}/observations`;

export const submitAttackRequestSchema = attackSchema.omit({ runId: true });
export type SubmitAttackRequest = z.infer<typeof submitAttackRequestSchema>;

// newlyConfirmed が false のときは、同じ攻撃ID の再送に保存済みの結果を返している
const attackConfirmedSchema = z.object({
  status: z.literal("confirmed"),
  result: attackResultSchema,
  newlyConfirmed: z.boolean(),
});

// キューへの登録までを終えた応答で、確定結果は待っていない。messageId は SQS が送信に返した MessageId
const attackAcceptedSchema = z.object({
  status: z.literal("accepted"),
  attackId: attackIdSchema,
  messageId: z.string().min(1),
});

export type AttackConfirmedResponse = z.infer<typeof attackConfirmedSchema>;

export const submitAttackResponseSchema = z.discriminatedUnion("status", [
  attackConfirmedSchema,
  attackAcceptedSchema,
  runFailureSchema,
]);
export type SubmitAttackResponse = z.infer<typeof submitAttackResponseSchema>;

export const observationLogResponseSchema = z.object({
  status: z.literal("read"),
  run: worldBossRunSchema,
  observations: observationLogSchema,
});
export type ObservationLogResponse = z.infer<typeof observationLogResponseSchema>;
