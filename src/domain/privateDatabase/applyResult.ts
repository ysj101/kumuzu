import { z } from "zod";

export const PRIVATE_DATABASE_API_BASE = "/api/private-database";

const elementApplyStateSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("available"),
    resourceId: z.string(),
    // EC2 はサブネットを移せないので、所属を変えると前のインスタンスを終了して作り直す
    replacedResourceIds: z.array(z.string()),
  }),
  z.object({ status: z.literal("failed"), reason: z.string() }),
]);
export type ElementApplyState = z.infer<typeof elementApplyStateSchema>;

const stepOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("done") }),
  z.object({ outcome: z.literal("failed"), reason: z.string() }),
  z.object({ outcome: z.literal("skipped") }),
]);
export type StepOutcome = z.infer<typeof stepOutcomeSchema>;

const appliedStepSchema = z.object({ description: z.string() }).and(stepOutcomeSchema);
export type AppliedStep = z.infer<typeof appliedStepSchema>;

// elements のキーは構成の要素 ID。steps は実行した順で、失敗した手順より後は実行しない
export const privateDatabaseApplyResultSchema = z.object({
  moduleLoadFailed: z.literal(true).optional(),
  elements: z.record(z.string(), elementApplyStateSchema),
  steps: z.array(appliedStepSchema),
});
export type PrivateDatabaseApplyResult = z.infer<typeof privateDatabaseApplyResultSchema>;
