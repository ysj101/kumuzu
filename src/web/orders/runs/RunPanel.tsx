import type { ReactNode } from "react";
import type { Design } from "../../../domain/orders/design.ts";
import { InputForm } from "./InputForm.tsx";
import { QueueObservations } from "./QueueObservations.tsx";
import { RunHistoryList } from "./RunHistoryList.tsx";
import type { RunHistoryState } from "./useRunHistory.ts";

type RunPanelProps = {
  targetId: string | null;
  pausedQueueId: string | null;
  children?: ReactNode;
  queueOnly: boolean;
  deliveryStopped: boolean;
  history: RunHistoryState;
  design: Design;
  sampleInput: string;
};

export const RunPanel = ({
  targetId,
  pausedQueueId,
  design,
  sampleInput,
  queueOnly,
  deliveryStopped,
  history,
  children,
}: RunPanelProps) => {
  return (
    <>
      {history.requestError !== null && (
        <p className="refusal" role="alert">
          <span>実行を依頼できませんでした：{history.requestError}</span>
        </p>
      )}
      <InputForm
        design={design}
        sampleInput={sampleInput}
        targetId={targetId}
        busy={history.busy}
        queueOnly={queueOnly}
        onSend={(nodeId, payload) => void history.sendInput(design, nodeId, payload)}
      />
      <QueueObservations
        pausedQueueId={pausedQueueId}
        design={design}
        records={history.records}
        busy={history.busy || deliveryStopped}
        onReceive={(nodeId) => {
          if (nodeId !== pausedQueueId) void history.receiveFrom(design, nodeId);
        }}
      />
      {children}
      <RunHistoryList records={history.records} />
    </>
  );
};
