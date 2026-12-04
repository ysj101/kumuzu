import { z } from "zod";
import type { RunId } from "./attack.ts";
import {
  confirmedStateReadSchema,
  experimentPathOf,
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

export const refreshTerminalsResponseSchema = z.discriminatedUnion("status", [
  terminalsRefreshedSchema,
  runFailureSchema,
]);
export type RefreshTerminalsResponse = z.infer<typeof refreshTerminalsResponseSchema>;

// 確定状態を保存先から読み出し、読めたことも読めなかったことも観測記録に残す
export const readConfirmedStateResponseSchema = z.discriminatedUnion("status", [
  confirmedStateReadSchema,
  runFailureSchema,
]);
export type ReadConfirmedStateResponse = z.infer<typeof readConfirmedStateResponseSchema>;
