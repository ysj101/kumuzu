import { z } from "zod";
import { runIdSchema, type RunId } from "./attack.ts";
import { runDeclarationSchema } from "./challenge.ts";
import { worldBossConfigurationSchema } from "./configuration.ts";
import { experimentRecordResponseSchema, procedureRunResponseSchema } from "./experimentControl.ts";
import {
  configurationUnresolvedSchema,
  runFailureSchema,
  runPathOf,
  worldBossRunSchema,
} from "./run.ts";

export const rerunsPathOf = (runId: RunId): string => `${runPathOf(runId)}/reruns`;

// 一つの実行の記録。終了した実行のものも、実行部が覚えているあいだは読める
export const runRecordSchema = experimentRecordResponseSchema.omit({ status: true });
export type RunRecord = z.infer<typeof runRecordSchema>;

// 実行部が覚えている実行の記録の一覧。開始した順
export const runRecordsResponseSchema = z.object({
  status: z.literal("read"),
  records: z.array(runRecordSchema),
});
export type RunRecordsResponse = z.infer<typeof runRecordsResponseSchema>;

// configuration は、流し直す先の構成。declaration を省くと、元の実行の宣言を引き継ぐ
export const rerunRequestSchema = z.object({
  configuration: worldBossConfigurationSchema,
  declaration: runDeclarationSchema.optional(),
});
export type RerunRequest = z.infer<typeof rerunRequestSchema>;

// 元の実行の記録から、流し直す手順を組み立てられなかった。実行は終了も開始もしていない
const notReproducibleSchema = z.object({
  status: z.literal("notReproducible"),
  reasons: z.array(z.string().min(1)).min(1),
});

// run は新しい実行。notes は、元の実行と同じ並びになるとは限らない箇所の注意。outcome は、手順を流した結果
const rerunStartedSchema = z.object({
  status: z.literal("rerun"),
  run: worldBossRunSchema,
  sourceRunId: runIdSchema,
  notes: z.array(z.string().min(1)),
  outcome: procedureRunResponseSchema,
});

export const rerunResponseSchema = z.discriminatedUnion("status", [
  rerunStartedSchema,
  notReproducibleSchema,
  configurationUnresolvedSchema,
  runFailureSchema,
]);
export type RerunResponse = z.infer<typeof rerunResponseSchema>;
