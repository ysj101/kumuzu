import {
  assessOrders,
  currentOrderConfiguration,
  defaultOrderRoles,
} from "../../domain/orders/assessment.ts";
import type { OrderRoles } from "../../domain/orders/roles.ts";
import type { Design } from "../../domain/orders/design.ts";
import type { RunRecord } from "../../domain/orders/runRecord.ts";
import { connectionStatusOf } from "./design/elementStatus.ts";
import type { DesignApplication } from "./design/useAppliedDesign.ts";

export const instructions = {
  snsTopic: [
    1,
    "注文の発信元を置こう",
    "注文を知らせる「SNS トピック」を押すか、矢印の先にドラッグしましょう。",
  ],
  sqsQueue: [
    2,
    "配送担当の受け取り箱を置こう",
    "注文をためておく「SQS キュー」を矢印の先に置きましょう。",
  ],
  connect: [3, "発信元と受け取り箱をつなごう", "SNS トピックの「つなぐ」を押しましょう。"],
  target: [3, "配送先を選ぼう", "SQS キューの「ここへつなぐ」を押しましょう。"],
  preparing: [4, "注文を発行しよう", "SNS から SQS への配送を準備しています。"],
  retry: [4, "接続を確認しよう", "構成図で失敗した箇所を確認し、再試行してください。"],
  publish: [
    4,
    "注文を発行しよう",
    "「購読中」になりました。「トピックへ発行」で注文を流しましょう。",
  ],
  receive: [
    5,
    "配送担当はもう受け取った？",
    "SNS が注文を受け付けました。配送担当の箱で「受信して調べる」を押しましょう。",
  ],
  complete: [
    5,
    "配送担当が同じ注文を受信しました！",
    "次は監査担当にも同じ注文を届けます。ここからはガイドなしで挑戦しましょう。",
  ],
} as const;

export type GuideStep = keyof typeof instructions;

export function guideStep(
  design: Design,
  records: RunRecord[],
  application: DesignApplication,
  source: string | null,
  roles: OrderRoles = defaultOrderRoles(design),
): GuideStep {
  const topic = design.nodes.find((n) => n.kind === "snsTopic");
  if (!topic) return "snsTopic";
  const queue = design.nodes.find((n) => n.kind === "sqsQueue" && n.id === roles.delivery);
  if (!queue) return "sqsQueue";
  const route = (c: { sourceNodeId: string; targetNodeId: string }) =>
    c.sourceNodeId === topic.id && c.targetNodeId === queue.id;
  const line = design.connections.find(route);
  if (!line) return source === topic.id ? "target" : "connect";
  const status = connectionStatusOf(application.applied, application.configurationKey, line.id);
  if (status.state === "failed") return "retry";
  if (status.state !== "available") return "preparing";
  // 注文IDや本文が同じでも、別の発行やキューへの直接送信は完了にしない。
  const index = records.findLastIndex((r) => r.kind === "input");
  const sent = records[index];
  if (
    sent?.kind !== "input" ||
    sent.operation !== "publish" ||
    sent.target.nodeId !== topic.id ||
    sent.outcome.status !== "accepted"
  )
    return "publish";
  const basic = assessOrders(design, records, roles)[0];
  if (basic?.status === "achieved") return "complete";
  if (basic?.status === "unmet") return "publish";
  // 旧構成の発行は受信だけでは回復できない。
  if (!currentOrderConfiguration(sent.configuration, design)) return "publish";
  return "receive";
}
