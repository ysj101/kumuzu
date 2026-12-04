import type { BossState } from "./bossState.ts";
import { isNotificationHoldArmed } from "./executedSteps.ts";
import type { ExperimentStep } from "./experimentProcedure.ts";
import type { TerminalNotificationStatus } from "./notificationControl.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { playerIdSchema, type PlayerId } from "./player.ts";

const BEFORE_FIRST_SEQUENCE = 0;

const observedAt = (
  event: ObservationEvent,
  point: ObservationEvent["point"],
  playerId: PlayerId,
): boolean =>
  event.point === point &&
  event.terminalPlayerId === playerId &&
  event.outcome.status === "observed";

// その端末への通知のうち、実験装置が保留したまま、まだ解放していないもの。溜まった順
export const pendingNotificationsOf = (
  events: ObservationEvent[],
  playerId: PlayerId,
): BossState[] => {
  const sorted = events.toSorted((earlier, later) => earlier.sequence - later.sequence);
  const lastReleasedSequence =
    sorted.findLast((event) => observedAt(event, "notificationReleased", playerId))?.sequence ??
    BEFORE_FIRST_SEQUENCE;
  return sorted.flatMap((event) =>
    event.point === "notificationHeld" &&
    event.terminalPlayerId === playerId &&
    event.outcome.status === "observed" &&
    event.sequence > lastReleasedSequence
      ? [event.outcome.response]
      : [],
  );
};

// 端末ごとの、通知の保留が効いているかと、溜まっている通知。実行した手順と観測記録だけから読む
export const terminalNotificationStatusesOf = (
  executedSteps: ExperimentStep[],
  events: ObservationEvent[],
): TerminalNotificationStatus[] =>
  playerIdSchema.options.map((playerId) => ({
    playerId,
    holding: isNotificationHoldArmed(executedSteps, playerId),
    pendingUpdates: pendingNotificationsOf(events, playerId),
  }));

// 溜まっている通知を、画面に添える一文にする
export const pendingVersionsTextOf = ({ pendingUpdates }: TerminalNotificationStatus): string =>
  pendingUpdates.length === 0
    ? "まだ溜まっている通知はありません"
    : `溜まっている通知：${pendingUpdates
        .map((update) => `状態バージョン ${update.stateVersion}`)
        .join("、")}`;
