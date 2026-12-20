import type { Assessment } from "../assessment.ts";
import type { Design } from "./design.ts";
import type { DesignSnapshot } from "./designSnapshot.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "./runRecord.ts";
import { resourceNameOf } from "./resourceName.ts";

import type { OrderRoles } from "./roles.ts";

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

// 受信を停止・再開した時点の履歴件数。停止中の操作は [start, end) に入る。
export type AuditPause = { queueId: string; start: number; end: number | null };

// 配送と無関係な要素の追加は、既に観測した経路を変えない。
const hasRoute = (snapshot: DesignSnapshot, design: Design, sent: InputRecord, queueId: string) => {
  const source = sent.target.nodeId;
  const unchanged = (id: string) =>
    snapshot.nodes.some(
      (node) =>
        node.id === id &&
        design.nodes.some(
          (current) =>
            current.id === id &&
            current.kind === node.kind &&
            current.label === node.label &&
            resourceNameOf(current) === node.resourceName,
        ),
    );
  if (!unchanged(source) || !unchanged(queueId)) return false;
  if (sent.operation === "sendMessage") return source === queueId;
  const connects = (line: { sourceNodeId: string; targetNodeId: string }) =>
    line.sourceNodeId === source && line.targetNodeId === queueId;
  return snapshot.connections.some(connects) && design.connections.some(connects);
};

export const assessOrders = (
  design: Design,
  records: readonly RunRecord[],
  roles: OrderRoles,
  followUp = false,
  pauses: readonly AuditPause[] = [],
): Assessment[] => {
  const basic: Assessment = {
    id: "orders-basic",
    title: "基本要件：今回の注文を配送が受信",
    status: "unobserved",
    reason: "現在の構成では、配送担当が今回の注文を受け取ったか、まだ確認できていません。",
    nextAction:
      "配送先を確認し、orderId を含む JSON を送信してください。\n配送キューで「受信して調べる」を押してください。",
  };
  const extra: Assessment = {
    id: "orders-audit",
    title: "追加要件：監査停止中に配送、再開後に監査が受信",
    status: "unobserved",
    reason: "配送用と監査用のキューで、同じ注文を受け取る必要があります。",
    nextAction:
      "監査の受信を止めて、SNS に注文を発行してください。\n配送キューで受信してから、監査の受信を再開してください。\n最後に監査キューで受信してください。",
  };
  const result = followUp ? [basic, extra] : [basic];
  const isQueue = (id: string | null) =>
    design.nodes.some((n) => n.id === id && n.kind === "sqsQueue");
  if (!roles.delivery || !isQueue(roles.delivery)) {
    basic.reason = "配送先が決まっていません。";
    basic.nextAction = "キューをつなぎ、候補が複数なら「配送」で受信先を選んでください。";
    extra.reason = "配送先を決めると監査の候補が決まります。";
    extra.nextAction = basic.nextAction;
    return result;
  }
  const index = records.findLastIndex((r) => r.kind === "input");
  const sent = records[index];
  if (!sent || sent.kind !== "input" || !hasRoute(sent.configuration, design, sent, roles.delivery))
    return result;
  if (!hasOrderId(sent.payload)) {
    basic.status = "unmet";
    basic.reason =
      "最後の入力では注文 ID を確認できませんでした。\nJSON の orderId には空でない文字列を指定してください。";
    return result;
  }
  if (sent.outcome.status !== "accepted") {
    basic.reason = "最後の送信に失敗しました。\n配送担当が受け取ったかは確認できていません。";
    return result;
  }
  // 最新の受信結果は観察欄に残し、判定には今回の送信に一致した最初の受信を使う。
  const evidence = (nodeId: string) => {
    const attempts = records
      .slice(index + 1)
      .filter(
        (r): r is ReceiveRecord =>
          r.kind === "receive" &&
          r.target.nodeId === nodeId &&
          hasRoute(r.configuration, design, sent, nodeId),
      );
    return attempts.find((r) => matchesOrder(sent, r, design)) ?? attempts.at(-1);
  };
  const delivery = evidence(roles.delivery);
  if (!delivery) {
    basic.nextAction = "配送キューで「受信して調べる」を押してください。";
    return result;
  }
  if (delivery.outcome.status === "failed") {
    basic.reason = "配送キューでの受信に失敗しました。";
    basic.nextAction = "配送キューでもう一度「受信して調べる」を押してください。";
    return result;
  }
  basic.status = matchesOrder(sent, delivery, design) ? "achieved" : "unmet";
  basic.reason =
    basic.status === "achieved"
      ? `メッセージ ID、本文、配送経路が一致しました。\n送信記録 ${sent.id}\n受信記録 ${delivery.id}`
      : delivery.outcome.messages.length === 0
        ? "配送キューから注文を受け取れませんでした。"
        : "本文、メッセージ ID または現在の購読経路が今回の注文と一致しません。";
  if (basic.status === "achieved") delete basic.nextAction;
  if (!followUp) return result;
  if (roles.audit === roles.delivery) {
    extra.status = "unmet";
    extra.reason = "監査には配送とは別のキューを指定してください。";
    return result;
  }
  if (!isQueue(roles.audit)) return result;
  if (sent.operation !== "publish") {
    extra.status = "unmet";
    extra.reason = "キューに直接送信したため、監査にも同じ注文が届いたか確認できません。";
    return result;
  }
  if (!roles.audit || !hasRoute(sent.configuration, design, sent, roles.audit)) return result;
  const audit = evidence(roles.audit);
  const pause = pauses.find(
    (p) => p.queueId === roles.audit && p.start <= index && (p.end === null || index < p.end),
  );
  if (!pause || (pause.end !== null && records.indexOf(delivery) >= pause.end)) {
    extra.status = "unmet";
    extra.reason = "発行から配送の受信まで、監査の受信を停止していた記録がありません。";
    return result;
  }
  if (pause.end === null) {
    extra.reason = "監査の受信を停止中です。";
    if (basic.status === "achieved")
      extra.nextAction = "監査の受信を再開し、監査キューで受信してください。";
    return result;
  }
  if (!audit || audit.outcome.status === "failed") {
    extra.reason = "再開した監査キューの受信結果を確認できていません。";
    extra.nextAction = "監査キューで受信してください。";
    return result;
  }
  const achieved =
    basic.status === "achieved" &&
    records.indexOf(audit) >= pause.end &&
    matchesOrder(sent, audit, design);
  extra.status = achieved ? "achieved" : "unmet";
  extra.reason = achieved
    ? `3件の記録で発行 ID と本文が一致しました。\n監査停止中の発行 ${sent.id}\n停止中に配送担当が受信 ${delivery.id}\n再開後に監査担当が受信 ${audit.id}`
    : "監査の停止中に配送担当が受け取った注文と、再開後に監査担当が受け取った注文が、同じ発行によるものか確認できませんでした。";
  if (achieved) delete extra.nextAction;
  return result;
};
