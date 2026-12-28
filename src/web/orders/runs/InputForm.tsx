import { RunIcon } from "../../RunIcon.tsx";
import { useState } from "react";
import { SERVICE_KIND_LABEL, type Design } from "../../../domain/orders/design.ts";
import { INPUT_OPERATION_LABEL, inputOperationOf } from "../../../domain/orders/nodeOperations.ts";

type InputFormProps = {
  orderId: string | undefined;
  design: Design;
  sampleInput: string;
  busy: boolean;
  targetId: string | null;
  guided: boolean;
  onSend: (nodeId: string, payload: string) => void;
};

export const InputForm = ({
  orderId,
  design,
  sampleInput,
  busy,
  onSend,
  targetId,
  guided,
}: InputFormProps) => {
  const [draft, setPayload] = useState(sampleInput);
  const payload = guided ? sampleInput : draft;
  const target = design.nodes.find((node) => node.id === targetId);
  return (
    <section className="run-section" aria-labelledby="input-heading">
      <h2 id="input-heading" tabIndex={-1}>
        <RunIcon name="input" />
        入力を流す
      </h2>
      {target === undefined ? (
        <p className="hint">
          {guided
            ? "注文を保存し、Webサーバーに送信先をつなぐと、注文IDを送れます。"
            : "構成図の「注文する」をSNSまたはSQSにつなぐと送信できます。"}
        </p>
      ) : (
        <>
          <p>
            入力先 <strong>{target.label}</strong>（{SERVICE_KIND_LABEL[target.kind]}）
          </p>
          {orderId ? (
            <details>
              <summary>
                注文ID <strong>{orderId}</strong>
              </summary>
              <code>{payload}</code>
            </details>
          ) : (
            <label className="field">
              <span>流すデータ</span>
              <textarea
                className="data"
                rows={2}
                readOnly={guided}
                value={payload}
                onChange={(event) => setPayload(event.target.value)}
              />
            </label>
          )}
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
