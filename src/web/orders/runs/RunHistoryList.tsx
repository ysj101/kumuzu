import { RunIcon } from "../../RunIcon.tsx";
import { describeConfiguration } from "../../../domain/orders/describeConfiguration.ts";
import { isSameConfiguration, type DesignSnapshot } from "../../../domain/orders/designSnapshot.ts";
import { INPUT_OPERATION_LABEL } from "../../../domain/orders/nodeOperations.ts";
import type { InputRecord, ReceiveRecord, RunRecord } from "../../../domain/orders/runRecord.ts";
import { formatTime } from "./formatTime.ts";

const InputOutcome = ({ record }: { record: InputRecord }) =>
  record.outcome.status === "accepted" ? (
    <p className="fact fact-observed">
      <strong>API が受け付けた</strong> · 到達は受信して確認します。
      <br />
      MessageId <code>{record.outcome.messageId}</code>
    </p>
  ) : (
    <p className="fact fact-failed">失敗：{record.outcome.reason}</p>
  );

const ReceiveOutcome = ({ record }: { record: ReceiveRecord }) => {
  if (record.outcome.status === "failed") {
    return <p className="fact fact-failed">失敗：{record.outcome.reason}</p>;
  }
  const { messages } = record.outcome;
  return (
    <div className="fact fact-observed">
      <p>
        {messages.length === 0
          ? "メッセージは無かった"
          : `${messages.length} 件を受信し、キューから取り除いた`}
      </p>
      {messages.map((message) => (
        <p key={message.messageId}>
          <code>{message.payload}</code>
          {message.deliveredBy !== null && (
            <span className="hint">
              {" "}
              トピック経由（発行時の MessageId <code>{message.deliveredBy.publishedMessageId}</code>
              ）
            </span>
          )}
        </p>
      ))}
    </div>
  );
};

const ConfigurationAtRun = ({
  configuration,
  current,
}: {
  configuration: DesignSnapshot;
  current: DesignSnapshot;
}) => {
  const same = isSameConfiguration(configuration, current);
  const lines = describeConfiguration(configuration);
  return (
    <details className="run-configuration" data-same-as-current={same}>
      <summary>{same ? "現在と同じ構成で実行" : "現在とは別の構成で実行"}</summary>
      <ul>
        {lines.length === 0 ? <li>要素なし</li> : lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </details>
  );
};

const RunEntry = ({ record, current }: { record: RunRecord; current: DesignSnapshot }) => (
  <li className="run-entry" data-kind={record.kind} data-outcome={record.outcome.status}>
    <p className="run-entry-head">
      <time dateTime={record.at}>{formatTime(record.at)}</time>
      <span className="run-entry-operation">
        {record.kind === "input" ? INPUT_OPERATION_LABEL[record.operation] : "キューを受信"}
      </span>
      <span>
        {record.target.label} <code>{record.target.resourceName}</code>
      </span>
    </p>
    {record.kind === "input" && <code className="run-entry-payload">{record.payload}</code>}
    {record.kind === "input" ? (
      <InputOutcome record={record} />
    ) : (
      <ReceiveOutcome record={record} />
    )}
    <ConfigurationAtRun configuration={record.configuration} current={current} />
  </li>
);

type RunHistoryListProps = { records: RunRecord[]; current: DesignSnapshot };

export const RunHistoryList = ({ records, current }: RunHistoryListProps) => (
  <section className="run-section" aria-labelledby="history-heading">
    <h2 id="history-heading">
      <RunIcon name="history" />
      実行履歴
    </h2>
    {records.length === 0 ? (
      <p className="hint">入力と受信の記録を、新しい順に表示します。</p>
    ) : (
      <ol className="run-list" reversed>
        {[...records].reverse().map((record) => (
          <RunEntry key={record.id} record={record} current={current} />
        ))}
      </ol>
    )}
  </section>
);
