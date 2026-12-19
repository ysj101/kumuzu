import { z } from "zod";
import { elementIdSchema } from "../elementId.ts";
import {
  connectionSourceSchema,
  portSchema,
  privateDatabaseConfigurationSchema,
} from "./configuration.ts";
import { privateDatabaseReadBackSchema } from "./readBack.ts";

// 判断する段。internetRoute と publicIp はインターネットから、sameVpc はサーバーからのときだけ見る
const reachabilityStageSchema = z.object({
  check: z.enum(["internetRoute", "publicIp", "sameVpc", "ingress"]),
  met: z.boolean(),
  detail: z.string(),
});
export type ReachabilityStage = z.infer<typeof reachabilityStageSchema>;

// 調べたい組。送り元はインターネットか構成の EC2、送り先は構成の EC2
export const reachabilityQuerySchema = z.object({
  from: connectionSourceSchema,
  to: elementIdSchema,
  port: portSchema,
});
export type ReachabilityQuery = z.infer<typeof reachabilityQuerySchema>;

// kumuzu はネットワーク ACL も送信の許可も作らないので、どちらも既定（すべて許可）として段に入れない。
// reachable は段がすべて満たされたとき。読めなかった設定があれば、推測せずに unread を返す
const reachabilitySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("reachable"), stages: z.array(reachabilityStageSchema) }),
  z.object({ status: z.literal("unreachable"), stages: z.array(reachabilityStageSchema) }),
  z.object({ status: z.literal("unread"), reason: z.string() }),
]);
export type Reachability = z.infer<typeof reachabilitySchema>;

const reachabilityVerdictSchema = z.object({
  query: reachabilityQuerySchema,
  reachability: reachabilitySchema,
});
export type ReachabilityVerdict = z.infer<typeof reachabilityVerdictSchema>;

export const privateDatabaseReachabilityRequestSchema = z.object({
  configuration: privateDatabaseConfigurationSchema,
  queries: z.array(reachabilityQuerySchema),
});
export type PrivateDatabaseReachabilityRequest = z.infer<
  typeof privateDatabaseReachabilityRequestSchema
>;

export const privateDatabaseReachabilitySchema = z.object({
  readBack: privateDatabaseReadBackSchema,
  verdicts: z.array(reachabilityVerdictSchema),
});
export type PrivateDatabaseReachability = z.infer<typeof privateDatabaseReachabilitySchema>;
