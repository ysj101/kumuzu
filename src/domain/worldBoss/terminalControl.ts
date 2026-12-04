import { z } from "zod";
import type { RunId } from "./attack.ts";
import {
  confirmedStateReadSchema,
  experimentPathOf,
  notApplicableSchema,
  terminalsRefreshedSchema,
} from "./experimentControl.ts";
import { playerIdSchema } from "./player.ts";
import { runFailureSchema } from "./run.ts";

export const terminalRefreshesPathOf = (runId: RunId): string =>
  `${experimentPathOf(runId)}/terminal-refreshes`;
export const confirmedStateReadsPathOf = (runId: RunId): string =>
  `${experimentPathOf(runId)}/confirmed-state-reads`;

// 指定した端末が確定状態を読み直す
export const refreshTerminalsRequestSchema = z.object({
  playerIds: z.array(playerIdSchema).min(1),
});
export type RefreshTerminalsRequest = z.infer<typeof refreshTerminalsRequestSchema>;

// notApplicable は、通知で表示を作る構成の実行。端末は読み直さず、表示も観測も変わらない
export const refreshTerminalsResponseSchema = z.discriminatedUnion("status", [
  terminalsRefreshedSchema,
  notApplicableSchema,
  runFailureSchema,
]);
export type RefreshTerminalsResponse = z.infer<typeof refreshTerminalsResponseSchema>;

// 確定状態を保存先から読み出し、読めたことも読めなかったことも観測記録に残す
export const readConfirmedStateResponseSchema = z.discriminatedUnion("status", [
  confirmedStateReadSchema,
  runFailureSchema,
]);
export type ReadConfirmedStateResponse = z.infer<typeof readConfirmedStateResponseSchema>;
