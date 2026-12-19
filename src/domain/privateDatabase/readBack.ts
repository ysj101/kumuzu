import { z } from "zod";
import { privateDatabaseApplyResultSchema } from "./applyResult.ts";

const internetRouteSchema = z.discriminatedUnion("present", [
  z.object({ present: z.literal(true), internetGatewayResourceId: z.string() }),
  z.object({ present: z.literal(false) }),
]);

// ID はどれもエミュレーターから読んだ値。subnet.elementId はサブネットのタグから引く
const serverReadBackSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("located"),
    instanceResourceId: z.string(),
    subnet: z.object({ elementId: z.string(), resourceId: z.string() }),
    // サブネットに経路表を関連付けていなければ、AWS では VPC のメイン経路表を使う
    routeTable: z.object({
      resourceId: z.string(),
      association: z.enum(["subnet", "main"]),
    }),
    internetRoute: internetRouteSchema,
  }),
  z.object({ status: z.literal("unread"), reason: z.string() }),
]);
export type ServerReadBack = z.infer<typeof serverReadBackSchema>;
export type LocatedServer = Extract<ServerReadBack, { status: "located" }>;

// servers のキーは構成の EC2 インスタンスの要素 ID。反映が終わらなければ読み戻さない
export const privateDatabaseReadBackSchema = z.object({
  applied: privateDatabaseApplyResultSchema,
  servers: z.record(z.string(), serverReadBackSchema),
});
export type PrivateDatabaseReadBack = z.infer<typeof privateDatabaseReadBackSchema>;
