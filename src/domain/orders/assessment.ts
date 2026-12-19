import type { Assessment } from "../assessment.ts";
import type { Design } from "./design.ts";
import type { DesignSnapshot } from "./designSnapshot.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "./runRecord.ts";
import { resourceNameOf } from "./resourceName.ts";

import type { OrderRoles } from "./roles.ts";
export { defaultOrderRoles, retainOrderRoles } from "./roles.ts";

export const hasOrderId = (payload: string): boolean => {
  try {
    const value: unknown = JSON.parse(payload);
    if (value === null || typeof value !== "object" || !("orderId" in value)) return false;
    return typeof value.orderId === "string" && value.orderId.trim().length > 0;
  } catch {
    return false;
  }
};

// Coordinates and array order do not change the deployed resources; names and routes do.
export const currentOrderConfiguration = (snapshot: DesignSnapshot, design: Design): boolean =>
  snapshot.nodes.length === design.nodes.length &&
  snapshot.connections.length === design.connections.length &&
  snapshot.nodes.every((node) =>
    design.nodes.some(
      (current) =>
        current.id === node.id &&
        current.kind === node.kind &&
        current.label === node.label &&
        resourceNameOf(current) === node.resourceName,
    ),
  ) &&
  snapshot.connections.every((line) =>
    design.connections.some(
      (current) =>
        current.sourceNodeId === line.sourceNodeId && current.targetNodeId === line.targetNodeId,
    ),
  );

const matchesOrder = (sent: InputRecord, received: ReceiveRecord, design: Design): boolean => {
  if (sent.outcome.status !== "accepted" || received.outcome.status !== "received") return false;
  const id = sent.outcome.messageId;
  return received.outcome.messages.some((message) => {
    if (message.payload !== sent.payload) return false;
    if (sent.operation === "sendMessage") {
      return (
        sent.target.nodeId === received.target.nodeId &&
        message.messageId === id &&
        message.deliveredBy === null
      );
    }
    const delivery = message.deliveredBy;
    return (
      delivery !== null &&
      delivery.publishedMessageId === id &&
      delivery.topicArn.endsWith(`:${sent.target.resourceName}`) &&
      design.connections.some(
        (line) =>
          line.id === delivery.connectionId &&
          line.sourceNodeId === sent.target.nodeId &&
          line.targetNodeId === received.target.nodeId,
      )
    );
  });
};

export const assessOrders = (
  design: Design,
  records: readonly RunRecord[],
  roles: OrderRoles,
): Assessment[] => {
  const basic: Assessment = {
    id: "orders-basic",
    title: "基本要件：今回の注文を配送が受信",
    status: "unobserved",
    reason: "現在の構成で orderId 付き JSON を送信して配送担当で受信してください。",
    nextAction: "役割を指定し、注文を送信して配送キューを受信する。",
  };
  const result = [basic];
  const isQueue = (id: string | null) =>
    design.nodes.some((n) => n.id === id && n.kind === "sqsQueue");
  if (!isQueue(roles.delivery)) return result;
  if (roles.delivery === roles.audit) {
    for (const assessment of result) {
      assessment.status = "unmet";
      assessment.reason = "配送と監査には別のキューを指定してください。同じ要素は兼任できません。";
    }
    return result;
  }
  const index = records.findLastIndex((r) => r.kind === "input");
  const sent = records[index];
  if (!sent || sent.kind !== "input" || !currentOrderConfiguration(sent.configuration, design))
    return result;
  if (!hasOrderId(sent.payload)) {
    basic.status = "unmet";
    basic.reason = "最後の入力に空でない文字列の orderId を持つ JSON がありません。";
    return result;
  }
  if (sent.outcome.status !== "accepted") {
    basic.reason = "最後の送信は失敗しました。受信の証拠は未確認です。";
    return result;
  }
  const latestReceive = (nodeId: string | null): ReceiveRecord | undefined =>
    records
      .slice(index + 1)
      .findLast((r): r is ReceiveRecord => r.kind === "receive" && r.target.nodeId === nodeId);
  const delivery = latestReceive(roles.delivery);
  if (!delivery || !currentOrderConfiguration(delivery.configuration, design)) return result;
  if (delivery.outcome.status === "failed") {
    basic.reason = "配送キューの受信に失敗しました。再受信してください。";
    return result;
  }
  basic.status = matchesOrder(sent, delivery, design) ? "achieved" : "unmet";
  basic.reason =
    basic.status === "achieved"
      ? `送信 ${sent.id} と受信 ${delivery.id} のメッセージ ID・本文・配送経路が一致しました。`
      : delivery.outcome.messages.length === 0
        ? "配送キューの受信結果は空です。新しい注文を送信して再受信してください。"
        : "本文、メッセージ ID または現在の購読経路が今回の注文と一致しません。";
  if (basic.status === "achieved") delete basic.nextAction;
  return result;
};
