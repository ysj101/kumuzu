import { z } from "zod";
import type { RunId } from "./attack.ts";
import { bossStateSchema } from "./bossState.ts";
import {
  experimentPathOf,
  notApplicableSchema,
  notificationHoldArmedSchema,
  notificationsReleasedSchema,
  refusedSchema,
} from "./experimentControl.ts";
import { playerIdSchema } from "./player.ts";

export const notificationsPathOf = (runId: RunId): string =>
  `${experimentPathOf(runId)}/notifications`;
export const notificationHoldsPathOf = (runId: RunId): string =>
  `${notificationsPathOf(runId)}/holds`;
export const notificationReleasesPathOf = (runId: RunId): string =>
  `${notificationsPathOf(runId)}/releases`;

// 通知の保留と解放は、端末ごとに行う
export const notificationTargetRequestSchema = z.object({ playerId: playerIdSchema });
export type NotificationTargetRequest = z.infer<typeof notificationTargetRequestSchema>;

// notApplicable は、通知で表示を作らない構成の実行。何も止めず、観測も残さない
export const holdNotificationsResponseSchema = z.discriminatedUnion("status", [
  notificationHoldArmedSchema,
  notApplicableSchema,
  refusedSchema,
]);
export type HoldNotificationsResponse = z.infer<typeof holdNotificationsResponseSchema>;

export const releaseNotificationsResponseSchema = z.discriminatedUnion("status", [
  notificationsReleasedSchema,
  notApplicableSchema,
  refusedSchema,
]);
export type ReleaseNotificationsResponse = z.infer<typeof releaseNotificationsResponseSchema>;

// holding は、その端末への通知の保留が効いているか。pendingUpdates は、保留されて溜まっている通知（溜まった順）
const terminalNotificationStatusSchema = z.object({
  playerId: playerIdSchema,
  holding: z.boolean(),
  pendingUpdates: z.array(bossStateSchema),
});
export type TerminalNotificationStatus = z.infer<typeof terminalNotificationStatusSchema>;

export const notificationStatusResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("read"), terminals: z.array(terminalNotificationStatusSchema) }),
  notApplicableSchema,
]);
export type NotificationStatusResponse = z.infer<typeof notificationStatusResponseSchema>;
