import type { ReactNode } from "react";
import type { Design } from "../../../domain/orders/design.ts";
import { InputForm } from "./InputForm.tsx";
import { QueueObservations } from "./QueueObservations.tsx";
import { RunHistoryList } from "./RunHistoryList.tsx";
import type { GuideStep } from "../guideProgress.ts";
import type { RunHistoryState } from "./useRunHistory.ts";

type RunPanelProps = {
  targetId: string | null;
  pausedQueueId: string | null;
  children?: ReactNode;
  step?: GuideStep;
  history: RunHistoryState;
  design: Design;
  sampleInput: string;
};

export const RunPanel = ({
  targetId,
  pausedQueueId,
  design,
  sampleInput,
  step,
  history,
  children,
}: RunPanelProps) => {
  return (
    <section className="run-area design-runs" aria-label="実行と観察">
      {history.requestError !== null && (
        <p className="refusal" role="alert">
          <span>実行を依頼できませんでした：{history.requestError}</span>
        </p>
      )}
      <InputForm
        design={design}
        sampleInput={sampleInput}
        targetId={targetId}
        busy={history.busy || (!!step && step !== "publish")}
        highlight={step === "publish"}
        onSend={(nodeId, payload) => void history.sendInput(design, nodeId, payload)}
      />
      <QueueObservations
        pausedQueueId={pausedQueueId}
        design={design}
        records={history.records}
        busy={history.busy || (!!step && step !== "receive")}
        highlight={step === "receive"}
        onReceive={(nodeId) => {
          if (nodeId !== pausedQueueId) void history.receiveFrom(design, nodeId);
        }}
      />
      {children}
      <RunHistoryList records={history.records} />
    </section>
  );
};
