import { z } from "zod";
import { privateDatabaseApplyResultSchema } from "./applyResult.ts";
import { ingressSchema } from "./ingress.ts";

// blackhole は、経路はあるが送り先のゲートウェイが VPC に付いていない状態。通信はどこへも出ない
const internetRouteSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("active"), internetGatewayResourceId: z.string() }),
  z.object({ state: z.literal("blackhole"), internetGatewayResourceId: z.string() }),
  z.object({ state: z.literal("absent") }),
]);

// そのサーバーのグループと、kumuzu が置ける形の受信の許可
const securityGroupReadingSchema = z.object({
  resourceId: z.string(),
  ingress: z.array(ingressSchema),
});
export type SecurityGroupReading = z.infer<typeof securityGroupReadingSchema>;

// ID はどれもエミュレーターから読んだ値。subnet.elementId はサブネットのタグから引く
const serverReadBackSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("located"),
    instanceResourceId: z.string(),
    publicIp: z.boolean(),
    subnet: z.object({
      elementId: z.string(),
      resourceId: z.string(),
      vpcResourceId: z.string(),
    }),
    // サブネットに経路表を関連付けていなければ、AWS では VPC のメイン経路表を使う
    routeTable: z.object({
      resourceId: z.string(),
      association: z.enum(["subnet", "main"]),
    }),
    internetRoute: internetRouteSchema,
    // そのサーバーのグループが読めなければ null。許可を推測で埋めない
    securityGroup: securityGroupReadingSchema.nullable(),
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
