import { z } from "zod";

export const emulatorStatusSchema = z.discriminatedUnion("reachable", [
  z.object({ reachable: z.literal(true), endpoint: z.string() }),
  z.object({ reachable: z.literal(false), reason: z.string(), retryCommand: z.string() }),
]);

export type EmulatorStatus = z.infer<typeof emulatorStatusSchema>;
