import { z } from "zod";
import { attackIdSchema } from "./attack.ts";
import { attackResultSchema } from "./bossState.ts";
import type { ObservationEvent } from "./observationEvent.ts";
import { observationSourceSchema } from "./observationPoint.ts";
import { playerIdSchema } from "./player.ts";

const attackStagePointSchema = z.enum([
  "pressed",
  "held",
  "released",
  "accepted",
  "enqueued",
  "confirmed",
]);

const attackStageSchema = z.object({
  point: attackStagePointSchema,
  sequence: z.int().positive(),
  source: observationSourceSchema,
  status: z.enum(["observed", "failed"]),
});
export type AttackStage = z.infer<typeof attackStageSchema>;

// 一つの攻撃が、押下から確定までのどこを、どの出所の観測で通ったか。stages は観測番号の順
export const attackProgressSchema = z.object({
  attackId: attackIdSchema,
  playerId: playerIdSchema,
  stages: z.array(attackStageSchema).min(1),
  heldNow: z.boolean(),
  result: attackResultSchema.nullable(),
});
export type AttackProgress = z.infer<typeof attackProgressSchema>;

type AttackEvent = Extract<ObservationEvent, { point: AttackStage["point"] }>;

const NEVER_OBSERVED_SEQUENCE = 0;

const isAttackEvent = (event: ObservationEvent): event is AttackEvent =>
  attackStagePointSchema.safeParse(event.point).success;

const stageOf = ({ point, sequence, source, outcome }: AttackEvent): AttackStage => ({
  point,
  sequence,
  source,
  status: outcome.status,
});

const lastSequenceAt = (stages: AttackStage[], point: AttackStage["point"]): number =>
  stages.findLast((stage) => stage.point === point && stage.status === "observed")?.sequence ??
  NEVER_OBSERVED_SEQUENCE;

const firstResultOf = (events: AttackEvent[]): AttackProgress["result"] =>
  events
    .flatMap((event) =>
      event.point === "confirmed" && event.outcome.status === "observed"
        ? [event.outcome.response]
        : [],
    )
    .at(0) ?? null;

const progressOf = (first: AttackEvent, events: AttackEvent[]): AttackProgress => {
  const stages = events.map(stageOf);
  return {
    attackId: first.attackId,
    playerId: first.terminalPlayerId,
    stages,
    heldNow: lastSequenceAt(stages, "held") > lastSequenceAt(stages, "released"),
    result: firstResultOf(events),
  };
};

// 攻撃ごとの経過を、最初に観測した順で返す。result は最初に確定した結果で、再送では変わらない
export const attackProgressesOf = (events: ObservationEvent[]): AttackProgress[] => {
  const attackEvents = events
    .toSorted((earlier, later) => earlier.sequence - later.sequence)
    .filter(isAttackEvent);
  const firstEvents = attackEvents.filter(
    (event, index) =>
      attackEvents.findIndex((other) => other.attackId === event.attackId) === index,
  );
  return firstEvents.map((first) =>
    progressOf(
      first,
      attackEvents.filter((event) => event.attackId === first.attackId),
    ),
  );
};
