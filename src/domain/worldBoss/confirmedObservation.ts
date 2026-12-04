import type { ConfirmedSnapshot } from "./bossState.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import type { ObservationPoint } from "./observationPoint.ts";

// 確定状態を最後に読み出した結果。laterObservationCount は、その読出しより後に記録された、
// 端末反映と通知を除く観測の数。0 でなければ、読み出した状態はいまの確定状態とは限らない
export type ConfirmedObservation =
  | { status: "unobserved" }
  | {
      status: "observed";
      sequence: number;
      confirmed: ConfirmedSnapshot;
      laterObservationCount: number;
    }
  | { status: "readFailed"; sequence: number; reason: string };

// 確定状態を変えない観測。端末が何を見せたか、通知がいつ届いたかは、保存先の状態に影響しない
const POINTS_AFTER_CONFIRMATION: ReadonlySet<ObservationPoint> = new Set([
  "terminalReflected",
  "notificationHoldArmed",
  "notificationHeld",
  "notificationReleased",
  "notificationDelivered",
]);

// 最後の読出しが失敗していれば、その前に読めた状態は返さない
export const latestConfirmedObservationOf = (events: ObservationEvent[]): ConfirmedObservation => {
  const latest = events
    .flatMap((event) => (event.point === "confirmedStateRead" ? [event] : []))
    .toSorted((earlier, later) => earlier.sequence - later.sequence)
    .at(-1);
  if (latest === undefined) {
    return { status: "unobserved" };
  }
  const { sequence, outcome } = latest;
  if (outcome.status === "failed") {
    return { status: "readFailed", sequence, reason: outcome.reason };
  }
  const laterObservationCount = events.filter(
    (event) => event.sequence > sequence && !POINTS_AFTER_CONFIRMATION.has(event.point),
  ).length;
  return { status: "observed", sequence, confirmed: outcome.response, laterObservationCount };
};
