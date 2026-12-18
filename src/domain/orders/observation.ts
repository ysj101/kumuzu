import type { Design } from "./design.ts";
import type { ReceiveRecord, RunRecord } from "./runRecord.ts";

// unobserved は「届いていない」ではなく「最後の入力のあと、このキューをまだ調べていない」
export type QueueObservation =
  { state: "unobserved" } | { state: "observed"; receive: ReceiveRecord };

const isAcceptedInput = (record: RunRecord): boolean =>
  record.kind === "input" && record.outcome.status === "accepted";

const isCompletedReceiveOf = (record: RunRecord, nodeId: string): record is ReceiveRecord =>
  record.kind === "receive" &&
  record.target.nodeId === nodeId &&
  record.outcome.status === "received";

// records は実行順。受け付けられた最後の入力より後に、このキューを受信できていれば「観察済み」
export const queueObservationOf = (
  records: RunRecord[],
  nodeId: string,
  design: Design,
): QueueObservation => {
  const lastInputIndex = records.findLastIndex(isAcceptedInput);
  const receive = records
    .slice(lastInputIndex + 1)
    .findLast((record) => isCompletedReceiveOf(record, nodeId));
  if (receive?.outcome.status !== "received") return { state: "unobserved" };

  // 履歴は変更せず、外した購読からのメッセージだけを現在の表示から除く。
  // 受信時から空だった場合と、絞り込んだ結果が空になった場合を区別する。
  const { outcome } = receive;
  const messages = outcome.messages.filter(({ deliveredBy }) => {
    const id = deliveredBy?.connectionId;
    return (
      id === undefined ||
      design.connections.some((line) => line.id === id && line.targetNodeId === nodeId)
    );
  });
  if (messages.length === outcome.messages.length) return { state: "observed", receive };
  if (messages.length === 0) return { state: "unobserved" };
  return { state: "observed", receive: { ...receive, outcome: { ...outcome, messages } } };
};
