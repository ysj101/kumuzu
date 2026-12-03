import { z } from "zod";

export const runnerHealthSchema = z.object({ status: z.literal("ok") });

export type RunnerHealth = z.infer<typeof runnerHealthSchema>;
