import { z } from "zod";
import { confirmedSnapshotSchema } from "./bossState.ts";
import { experimentProcedureSchema } from "./experimentProcedure.ts";
import { attackOrdersSchema } from "./observationOrder.ts";
import { terminalDisplaySchema } from "./terminalDisplay.ts";

const MIN_ALTERNATIVE_OUTCOME_COUNT = 2;

// 期待は参照構成ごとに持つ。参加者が作った構成の結果を、この期待で採点しない
export const referenceConfigurationSchema = z.enum([
  "referenceSync",
  "referenceAsync",
  "referenceNotified",
]);
export type ReferenceConfiguration = z.infer<typeof referenceConfigurationSchema>;

// 書かなかった順序と端末は、その実験では固定しない
export const expectedOutcomeSchema = z.object({
  confirmed: confirmedSnapshotSchema,
  terminalDisplays: z.array(terminalDisplaySchema),
  attackOrders: attackOrdersSchema.partial(),
});
export type ExpectedOutcome = z.infer<typeof expectedOutcomeSchema>;

// 勝者が一つに決まる実験と、競争の結果が複数ありうる実験を分けて表す
export const experimentExpectationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("fixedOutcome"),
    configuration: referenceConfigurationSchema,
    outcome: expectedOutcomeSchema,
  }),
  z.object({
    kind: z.literal("oneOfOutcomes"),
    configuration: referenceConfigurationSchema,
    outcomes: z.array(expectedOutcomeSchema).min(MIN_ALTERNATIVE_OUTCOME_COUNT),
  }),
]);
export type ExperimentExpectation = z.infer<typeof experimentExpectationSchema>;

export const experimentScenarioSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  procedure: experimentProcedureSchema,
  expectations: z.array(experimentExpectationSchema).min(1),
});
export type ExperimentScenario = z.infer<typeof experimentScenarioSchema>;
