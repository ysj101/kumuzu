import { z } from "zod";
import { attackIdSchema, damageSchema, runIdSchema } from "./attack.ts";
import { attackResultSchema, confirmedSnapshotSchema } from "./bossState.ts";
import { holdPointSchema } from "./experimentProcedure.ts";
import { observationSourceSchema } from "./observationPoint.ts";
import { playerIdSchema } from "./player.ts";
import { terminalDisplaySchema } from "./terminalDisplay.ts";

const failedOutcomeSchema = z.object({ status: z.literal("failed"), reason: z.string().min(1) });

const outcomeOf = <Response extends z.ZodType>(response: Response) =>
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("observed"), response }),
    failedOutcomeSchema,
  ]);

// 観測番号は実行の中で一意に増える。順序はこの番号で読み、時刻や配列の並びには頼らない
const eventBaseSchema = z.object({
  runId: runIdSchema,
  sequence: z.int().positive(),
  source: observationSourceSchema,
});

const attackEventOf = <Point extends string, Response extends z.ZodType>(
  point: Point,
  response: Response,
) =>
  eventBaseSchema.extend({
    point: z.literal(point),
    attackId: attackIdSchema,
    terminalPlayerId: playerIdSchema,
    outcome: outcomeOf(response),
  });

const holdResponseSchema = z.object({ holdPoint: holdPointSchema });

// 端末への応答の中身は accepted には持たせない。端末が何を見せたかは terminalReflected で読む
const acceptedEventSchema = attackEventOf("accepted", z.null());

const terminalReflectedEventSchema = eventBaseSchema.extend({
  point: z.literal("terminalReflected"),
  attackId: attackIdSchema.nullable(),
  terminalPlayerId: playerIdSchema,
  outcome: outcomeOf(terminalDisplaySchema),
});

const confirmedStateReadEventSchema = eventBaseSchema.extend({
  point: z.literal("confirmedStateRead"),
  attackId: z.null(),
  terminalPlayerId: z.null(),
  outcome: outcomeOf(confirmedSnapshotSchema),
});

export const observationEventSchema = z.discriminatedUnion("point", [
  attackEventOf("pressed", z.object({ damage: damageSchema })),
  attackEventOf("held", holdResponseSchema),
  attackEventOf("released", holdResponseSchema),
  acceptedEventSchema,
  attackEventOf("confirmed", attackResultSchema),
  terminalReflectedEventSchema,
  confirmedStateReadEventSchema,
]);
export type ObservationEvent = z.infer<typeof observationEventSchema>;

type Unnumbered<Event> = Event extends ObservationEvent ? Omit<Event, "runId" | "sequence"> : never;
// 実行ID と観測番号は記録するときに付ける
export type UnnumberedObservation = Unnumbered<ObservationEvent>;

const logProblemsOf = (events: ObservationEvent[]): string[] => {
  const sequences = events.map((event) => event.sequence);
  return [
    ...(new Set(events.map((event) => event.runId)).size > 1
      ? ["別の実行の観測が混ざっています"]
      : []),
    ...(new Set(sequences).size === sequences.length ? [] : ["観測番号が重複しています"]),
  ];
};

// 一つの実行の観測記録
export const observationLogSchema = z
  .array(observationEventSchema)
  .superRefine((events, context) => {
    logProblemsOf(events).forEach((message) => {
      context.addIssue({ code: "custom", message });
    });
  });
export type ObservationLog = z.infer<typeof observationLogSchema>;
