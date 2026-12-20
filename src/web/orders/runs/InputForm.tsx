import { RunIcon } from "../../RunIcon.tsx";
import { useState } from "react";
import { SERVICE_KIND_LABEL, type Design } from "../../../domain/orders/design.ts";
import { INPUT_OPERATION_LABEL, inputOperationOf } from "../../../domain/orders/nodeOperations.ts";

type InputFormProps = {
  design: Design;
  sampleInput: string;
  busy: boolean;
  targetId: string | null;
  highlight?: boolean;
  onSend: (nodeId: string, payload: string) => void;
};

export const InputForm = ({
  design,
  sampleInput,
  busy,
  onSend,
  targetId,
  highlight,
}: InputFormProps) => {
  const [payload, setPayload] = useState(sampleInput);
  const target = design.nodes.find((node) => node.id === targetId);
  return (
    <section className="run-section" aria-labelledby="input-heading">
      <h2 id="input-heading" tabIndex={-1}>
        <RunIcon name="input" />
        入力を流す
      </h2>
      {target === undefined ? (
        <p className="hint">構成図の「注文する」をSNSまたはSQSにつなぐと送信できます。</p>
      ) : (
        <>
          <p>
            入力先 <strong>{target.label}</strong>（{SERVICE_KIND_LABEL[target.kind]}）
          </p>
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
            data-highlight={highlight || undefined}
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
