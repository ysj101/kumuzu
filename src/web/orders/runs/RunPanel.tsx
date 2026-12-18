import type { Design } from "../../../domain/orders/design.ts";
import { snapshotDesign } from "../../../domain/orders/designSnapshot.ts";
import { InputForm } from "./InputForm.tsx";
import { QueueObservations } from "./QueueObservations.tsx";
import { RunHistoryList } from "./RunHistoryList.tsx";
import { useRunHistory } from "./useRunHistory.ts";

type RunPanelProps = { design: Design; sampleInput: string };

export const RunPanel = ({ design, sampleInput }: RunPanelProps) => {
  const history = useRunHistory();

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
        busy={history.busy}
        onSend={(nodeId, payload) => void history.sendInput(design, nodeId, payload)}
      />
      <QueueObservations
        design={design}
        records={history.records}
        busy={history.busy}
        onReceive={(nodeId) => void history.receiveFrom(design, nodeId)}
      />
      <RunHistoryList records={history.records} current={snapshotDesign(design)} />
    </section>
  );
};
