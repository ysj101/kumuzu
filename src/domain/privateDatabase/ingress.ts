import { z } from "zod";

// 受信の許可の送り元。送り元の EC2 のセキュリティグループか、インターネット（0.0.0.0/0）
const ingressSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("internet") }),
  z.object({ kind: z.literal("securityGroup"), resourceId: z.string() }),
]);
export type IngressSource = z.infer<typeof ingressSourceSchema>;

// kumuzu が置く形の受信の許可。TCP の一つのポート。読み戻しが返す値なので、ポートは構成より広く受ける
export const ingressSchema = z.object({ source: ingressSourceSchema, port: z.number().int() });
export type Ingress = z.infer<typeof ingressSchema>;

export const INTERNET_SOURCE: IngressSource = { kind: "internet" };
