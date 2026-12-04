import { z } from "zod";
import { attackIdSchema } from "./attack.ts";
import type { AttackId } from "./attack.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import type { ObservationPoint } from "./observationPoint.ts";

export const attackOrdersSchema = z.object({
  pressed: z.array(attackIdSchema),
  accepted: z.array(attackIdSchema),
  confirmed: z.array(attackIdSchema),
});
export type AttackOrders = z.infer<typeof attackOrdersSchema>;

const bySequence = (earlier: ObservationEvent, later: ObservationEvent): number =>
  earlier.sequence - later.sequence;

// 失敗した観測は順序に数えない。再送は最初に観測した位置だけを残す
export const attackOrderAt = (events: ObservationEvent[], point: ObservationPoint): AttackId[] => {
  const attackIds = events
    .toSorted(bySequence)
    .flatMap((event) =>
      event.point === point && event.outcome.status === "observed" && event.attackId !== null
        ? [event.attackId]
        : [],
    );
  return [...new Set(attackIds)];
};

export const attackOrdersOf = (events: ObservationEvent[]): AttackOrders => ({
  pressed: attackOrderAt(events, "pressed"),
  accepted: attackOrderAt(events, "accepted"),
  confirmed: attackOrderAt(events, "confirmed"),
});
