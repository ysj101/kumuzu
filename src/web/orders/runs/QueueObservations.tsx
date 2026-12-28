import type { AuditLesson } from "./RunPanel.tsx";
import { RunIcon } from "../../RunIcon.tsx";
import type { Design, DesignNode } from "../../../domain/orders/design.ts";
import { canReceiveFrom } from "../../../domain/orders/nodeOperations.ts";
import { queueObservationOf, type QueueObservation } from "../../../domain/orders/observation.ts";
import type { RunRecord } from "../../../domain/orders/runRecord.ts";
import { formatTime } from "./formatTime.ts";

const ObservedFact = ({ observation }: { observation: QueueObservation }) => {
  if (observation.state === "unobserved" || observation.receive.outcome.status !== "received") {
    return <p className="fact fact-unobserved">未確認 · 受信結果はまだありません</p>;
  }
  const { messages } = observation.receive.outcome;
  return (
    <div className="fact fact-observed">
      <p>
        {formatTime(observation.receive.at)} に調べた結果：
        {messages.length === 0 ? "メッセージは無かった" : `${messages.length} 件を受信`}
      </p>
      {messages.map((message) => (
        <code key={message.messageId}>{message.payload}</code>
      ))}
    </div>
  );
};

type QueueRowProps = {
  auditLesson: AuditLesson | undefined;
  node: DesignNode;
  paused: boolean;
  observation: QueueObservation;
  busy: boolean;
  onReceive: () => void;
};

function CompactFact({
  observation,
  orderId,
}: {
  observation: QueueObservation;
  orderId: string | undefined;
}) {
  if (observation.state === "unobserved" || observation.receive.outcome.status !== "received")
    return <p className="fact fact-unobserved">未確認</p>;
  const { messages } = observation.receive.outcome;
  const currentOrder =
    orderId && messages.length === 1 && messages[0]?.payload === JSON.stringify({ orderId });
  const summary = currentOrder
    ? orderId + " を受信"
    : messages.length
      ? messages.length + "件を受信"
      : "メッセージは無かった";
  return (
    <details className="fact fact-observed" key={observation.receive.id}>
      <summary>
        {summary} · {formatTime(observation.receive.at)}
      </summary>
      {messages.map((message) => (
        <code key={message.messageId}>{message.payload}</code>
      ))}
    </details>
  );
}

const QueueRow = ({ auditLesson, node, observation, busy, onReceive, paused }: QueueRowProps) => (
  <li className="queue-row" data-node-id={node.id} data-observation={observation.state}>
    {auditLesson?.audit === node.id && (
      <div className="audit-switch">
        <strong role="status">監査 · {paused ? "受信停止中" : "受信可能"}</strong>
        <button type="button" className="quiet" disabled={busy} onClick={auditLesson.toggleAudit}>
          {paused ? "監査の受信を再開" : "監査の受信を停止"}
        </button>
      </div>
    )}
    <div className="queue-row-head">
      <span className="queue-row-name">
        {auditLesson?.delivery === node.id && "配送 · "}
        {node.label}
      </span>
      <button type="button" className="quiet" disabled={busy || paused} onClick={onReceive}>
        {paused ? "監査の受信を停止中" : "受信して調べる"}
      </button>
    </div>
    {auditLesson ? (
      <CompactFact observation={observation} orderId={auditLesson.orderId} />
    ) : (
      <ObservedFact observation={observation} />
    )}
  </li>
);

type QueueObservationsProps = {
  auditLesson: AuditLesson | undefined;
  design: Design;
  pausedQueueId: string | null;
  records: RunRecord[];
  busy: boolean;
  onReceive: (nodeId: string) => void;
};

export const QueueObservations = ({
  auditLesson,
  design,
  pausedQueueId,
  records,
  busy,
  onReceive,
}: QueueObservationsProps) => {
  const queues = design.nodes.filter((node) => canReceiveFrom(node.kind));
  if (auditLesson) {
    const rank = (node: DesignNode) =>
      node.id === auditLesson.delivery ? 0 : node.id === auditLesson.audit ? 1 : 2;
    queues.sort((a, b) => rank(a) - rank(b));
  }
  return (
    <section className="run-section" aria-labelledby="observe-heading">
      <h2 id="observe-heading" tabIndex={-1}>
        <RunIcon name="observe" />
        結果を調べる
      </h2>
      <p className="hint">受信すると、そのメッセージはキューから取り除かれます。</p>
      {queues.length === 0 ? (
        <p className="hint">SQS キューを配置すると、ここで受信できます。</p>
      ) : (
        <ul className="queue-list">
          {queues.map((node) => (
            <QueueRow
              auditLesson={auditLesson}
              key={node.id}
              node={node}
              paused={node.id === pausedQueueId}
              observation={queueObservationOf(records, node.id, design)}
              busy={busy}
              onReceive={() => onReceive(node.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
