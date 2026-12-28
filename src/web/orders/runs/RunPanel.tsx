import { RunError } from "../../Execution.tsx";
import type { ReactNode } from "react";
import type { Design } from "../../../domain/orders/design.ts";
import { InputForm } from "./InputForm.tsx";
import { QueueObservations } from "./QueueObservations.tsx";

import type { RunHistoryState } from "./useRunHistory.ts";

export type AuditLesson = {
  delivery: string | null;
  audit: string | null;
  toggleAudit: () => void;
  orderId: string | undefined;
};

type RunPanelProps = {
  auditLesson: AuditLesson | undefined;
  targetId: string | null;
  pausedQueueId: string | null;
  children?: ReactNode;
  guided: boolean;
  deliveryStopped: boolean;
  history: RunHistoryState;
  design: Design;
  sampleInput: string;
};

export const RunPanel = ({
  auditLesson,
  targetId,
  pausedQueueId,
  design,
  sampleInput,
  guided,
  deliveryStopped,
  history,
  children,
}: RunPanelProps) => {
  const last = history.records.at(-1);

  const content = (
    <>
      {history.requestError !== null && (
        <RunError>
          <span>実行を依頼できませんでした：{history.requestError}</span>
        </RunError>
      )}
      {auditLesson && children}
      <InputForm
        orderId={auditLesson?.orderId}
        design={design}
        sampleInput={sampleInput}
        targetId={targetId}
        busy={history.busy}
        guided={guided}
        onSend={(nodeId, payload) => void history.sendInput(design, nodeId, payload)}
      />
      {auditLesson && last?.outcome.status === "failed" && (
        <p role="alert" className="fact fact-failed">
          {last.outcome.reason}
        </p>
      )}
      <QueueObservations
        auditLesson={auditLesson}
        pausedQueueId={pausedQueueId}
        design={design}
        records={history.records}
        busy={history.busy || deliveryStopped}
        onReceive={(nodeId) => {
          if (nodeId !== pausedQueueId) void history.receiveFrom(design, nodeId);
        }}
      />
      {!auditLesson && children}
    </>
  );
  return auditLesson ? <div className="audit-lesson">{content}</div> : content;
};
