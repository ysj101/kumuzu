import { z } from "zod";

const failedStateSchema = z.object({ status: z.literal("failed"), reason: z.string() });

export const nodeStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("available"), resourceName: z.string(), resourceArn: z.string() }),
  failedStateSchema,
]);
export type NodeState = z.infer<typeof nodeStateSchema>;

export const connectionStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("available"), subscriptionArn: z.string() }),
  failedStateSchema,
]);
export type ConnectionState = z.infer<typeof connectionStateSchema>;

// キーは図の要素（ノード・接続）の ID
export const applyResultSchema = z.object({
  nodes: z.record(z.string(), nodeStateSchema),
  connections: z.record(z.string(), connectionStateSchema),
});
export type ApplyResult = z.infer<typeof applyResultSchema>;
