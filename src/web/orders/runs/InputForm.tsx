import { RunIcon } from "../../RunIcon.tsx";
import { useState } from "react";
import { SERVICE_KIND_LABEL, type Design } from "../../../domain/orders/design.ts";
import { INPUT_OPERATION_LABEL, inputOperationOf } from "../../../domain/orders/nodeOperations.ts";

type InputFormProps = {
  design: Design;
  sampleInput: string;
  busy: boolean;
  onSend: (nodeId: string, payload: string) => void;
};

export const InputForm = ({ design, sampleInput, busy, onSend }: InputFormProps) => {
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [payload, setPayload] = useState(sampleInput);
  const target = design.nodes.find((node) => node.id === selectedNodeId) ?? design.nodes[0];

  return (
    <section className="run-section" aria-labelledby="input-heading">
      <h2 id="input-heading">
        <RunIcon name="input" />
        入力を流す
      </h2>
      {target === undefined ? (
        <p className="hint">構成図にサービスを置くと、入力先を選べます。</p>
      ) : (
        <>
          <label className="field">
            <span>入力先</span>
            <select value={target.id} onChange={(event) => setSelectedNodeId(event.target.value)}>
              {design.nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}（{SERVICE_KIND_LABEL[node.kind]}）
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>流すデータ</span>
            <textarea
              className="data"
              rows={2}
              value={payload}
              onChange={(event) => setPayload(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy || payload === ""}
            onClick={() => onSend(target.id, payload)}
          >
            <span aria-hidden="true">▶ </span>
            {INPUT_OPERATION_LABEL[inputOperationOf(target.kind)]}
          </button>
        </>
      )}
    </section>
  );
};
