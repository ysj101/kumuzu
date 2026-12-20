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
  node: DesignNode;
  paused: boolean;
  observation: QueueObservation;
  busy: boolean;
  highlight?: boolean;
  onReceive: () => void;
};

const QueueRow = ({ node, observation, busy, highlight, onReceive, paused }: QueueRowProps) => (
  <li className="queue-row" data-node-id={node.id} data-observation={observation.state}>
    <div className="queue-row-head">
      <span className="queue-row-name">{node.label}</span>
      <button
        type="button"
        className="quiet"
        data-highlight={highlight || undefined}
        disabled={busy || paused}
        onClick={onReceive}
      >
        {paused ? "監査の受信を停止中" : "受信して調べる"}
      </button>
    </div>
    <ObservedFact observation={observation} />
  </li>
);

type QueueObservationsProps = {
  design: Design;
  pausedQueueId: string | null;
  records: RunRecord[];
  busy: boolean;
  highlight?: boolean;
  onReceive: (nodeId: string) => void;
};

export const QueueObservations = ({
  design,
  pausedQueueId,
  records,
  busy,
  highlight,
  onReceive,
}: QueueObservationsProps) => {
  const queues = design.nodes.filter((node) => canReceiveFrom(node.kind));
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
              key={node.id}
              node={node}
              paused={node.id === pausedQueueId}
              observation={queueObservationOf(records, node.id, design)}
              busy={busy}
              highlight={highlight}
              onReceive={() => onReceive(node.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
};
