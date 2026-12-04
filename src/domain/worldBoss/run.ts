import { z } from "zod";
import { runIdSchema, type RunId } from "./attack.ts";
import { confirmedSnapshotSchema } from "./bossState.ts";
import { initialHpSchema, runDeclarationSchema } from "./challenge.ts";
import { worldBossConfigurationSchema } from "./configuration.ts";
import { configurationProblemSchema } from "./configurationResolution.ts";
import { worldBossConfigurationSnapshotSchema } from "./configurationSnapshot.ts";

export const WORLD_BOSS_API_BASE = "/api/world-boss";
export const WORLD_BOSS_RUNS_PATH = `${WORLD_BOSS_API_BASE}/runs`;

export const runPathOf = (runId: RunId): string =>
  `${WORLD_BOSS_RUNS_PATH}/${encodeURIComponent(runId)}`;

export const confirmedStatePathOf = (runId: RunId): string => `${runPathOf(runId)}/confirmed`;

export const endRunPathOf = (runId: RunId): string => `${runPathOf(runId)}/end`;

// 実行部が覚えている一つの実行。終了すると保存先の状態は消え、endedAt だけが残る。
// configuration は開始時の構成の版で、実行のあいだ変わらない。
// declaration は開始時に設計者が書いていた宣言。rerunOfRunId は、入力と制御条件を引き継いだ元の実行
export const worldBossRunSchema = z.object({
  runId: runIdSchema,
  initialHp: initialHpSchema,
  configuration: worldBossConfigurationSnapshotSchema,
  declaration: runDeclarationSchema,
  rerunOfRunId: runIdSchema.nullable(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});
export type WorldBossRun = z.infer<typeof worldBossRunSchema>;

// configuration を省いた依頼は、参照の同期構成で実行する
export const startRunRequestSchema = z.object({
  initialHp: initialHpSchema,
  configuration: worldBossConfigurationSchema.optional(),
  declaration: runDeclarationSchema.optional(),
});
export type StartRunRequest = z.infer<typeof startRunRequestSchema>;

const emulatorUnreachableSchema = z.object({
  status: z.literal("emulatorUnreachable"),
  reason: z.string(),
  retryCommand: z.string(),
});

const failedSchema = z.object({ status: z.literal("failed"), reason: z.string() });

export const runFailureSchema = z.discriminatedUnion("status", [
  emulatorUnreachableSchema,
  failedSchema,
]);
export type RunFailure = z.infer<typeof runFailureSchema>;

// confirmed は保存先から読み出した確定状態。開始の応答でも、初期化のあとに読み直したものを返す
const observedRunSchema = z.object({ run: worldBossRunSchema, confirmed: confirmedSnapshotSchema });

// 構成から実行先を解決できず、実行を開始しなかった。problems はどの端点に問題があるかを示す
export const configurationUnresolvedSchema = z.object({
  status: z.literal("configurationUnresolved"),
  problems: z.array(configurationProblemSchema).min(1),
});

export const startRunResponseSchema = z.discriminatedUnion("status", [
  observedRunSchema.extend({ status: z.literal("started") }),
  configurationUnresolvedSchema,
  emulatorUnreachableSchema,
  failedSchema,
]);
export type StartRunResponse = z.infer<typeof startRunResponseSchema>;

export const confirmedStateResponseSchema = z.discriminatedUnion("status", [
  observedRunSchema.extend({ status: z.literal("read") }),
  emulatorUnreachableSchema,
  failedSchema,
]);
export type ConfirmedStateResponse = z.infer<typeof confirmedStateResponseSchema>;

export const endRunResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ended"), run: worldBossRunSchema }),
  emulatorUnreachableSchema,
  failedSchema,
]);
export type EndRunResponse = z.infer<typeof endRunResponseSchema>;
