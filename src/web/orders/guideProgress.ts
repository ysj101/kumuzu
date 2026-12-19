import { assessOrders, currentOrderConfiguration } from "../../domain/orders/assessment.ts";
import type { Design } from "../../domain/orders/design.ts";
import type { RunRecord } from "../../domain/orders/runRecord.ts";
import { connectionStatusOf } from "./design/elementStatus.ts";
import type { DesignApplication } from "./design/useAppliedDesign.ts";

export const REQUEST = "user-request";

export const instructions = {
  requirements: [1, "要件を読む"],
  snsTopic: [
    2,
    "注文の発信元を置こう",
    "「SNS トピック」を押してください。\n矢印の先にドラッグしても配置できます。",
  ],
  request: [3, "注文をSNSにつなごう", "「注文する」カードで「つなぐ」を押してください。"],
  requestTarget: [3, "注文の入力先を選ぼう", "SNS トピックの「ここへつなぐ」を押してください。"],
  sqsQueue: [
    4,
    "配送担当の受け取り箱を置こう",
    "矢印の先に「SQS キュー」を置いてください。\n配送担当が受け取るまで、ここに注文がたまります。",
  ],
  connect: [5, "発信元と受け取り箱をつなごう", "SNS トピックの「つなぐ」を押してください。"],
  target: [5, "配送先を選ぼう", "SQS キューの「ここへつなぐ」を押してください。"],
  preparing: [6, "注文を発行しよう", "SNS から SQS への配送を準備しています。"],
  retry: [6, "接続を確認しよう", "構成図で失敗した箇所を確認し、再試行してください。"],
  publish: [
    6,
    "注文を発行しよう",
    "SQS キューが「購読中」になりました。\n「トピックへ発行」を押して注文を送ってください。",
  ],
  receive: [
    7,
    "配送担当はもう受け取った？",
    "SNS が注文を受け付けました。\n配送担当のキューで「受信して調べる」を押してください。",
  ],
  complete: [
    7,
    "配送担当が同じ注文を受信しました！",
    "「実際にやってみよう」で追加要件に進めます。\n今の構成を自由に編集することもできます。",
  ],
} as const;

export type GuideStep = keyof typeof instructions;

export function guideStep(
  design: Design,
  records: RunRecord[],
  application: DesignApplication,
  source: string | null,
  targetId: string | null,
): GuideStep {
  const topic = design.nodes.find((n) => n.kind === "snsTopic");
  if (!topic) return "snsTopic";
  if (targetId !== topic.id) return source === REQUEST ? "requestTarget" : "request";
  const queue = design.nodes.find((n) => n.kind === "sqsQueue");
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
  const basic = assessOrders(design, records, { delivery: queue.id, audit: null })[0];
  if (basic?.status === "achieved") return "complete";
  if (basic?.status === "unmet") return "publish";
  // 旧構成の発行は受信だけでは回復できない。
  if (!currentOrderConfiguration(sent.configuration, design)) return "publish";
  return "receive";
}
