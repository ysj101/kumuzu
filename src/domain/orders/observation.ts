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
export const queueObservationOf = (records: RunRecord[], nodeId: string): QueueObservation => {
  const lastInputIndex = records.findLastIndex(isAcceptedInput);
  const receive = records
    .slice(lastInputIndex + 1)
    .findLast((record) => isCompletedReceiveOf(record, nodeId));
  return receive === undefined ? { state: "unobserved" } : { state: "observed", receive };
};
