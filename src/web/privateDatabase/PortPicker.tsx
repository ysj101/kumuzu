import { useState } from "react";
import { HIGHEST_PORT, LOWEST_PORT } from "../../domain/privateDatabase/configuration.ts";
import { COMMON_PORTS } from "./port.ts";

type PortPickerProps = {
  fromLabel: string;
  toLabel: string;
  onChoose: (text: string) => void;
  onCancel: () => void;
};

export const PortPicker = ({ fromLabel, toLabel, onChoose, onCancel }: PortPickerProps) => {
  const [text, setText] = useState("");
  return (
    <form
      className="port-picker"
      aria-label="矢印のポート"
      onSubmit={(event) => {
        event.preventDefault();
        onChoose(text);
      }}
    >
      <p>
        <strong>
          {fromLabel} → {toLabel}
        </strong>
        の矢印で、受け入れるポートを選びます
      </p>
      <div className="port-choices">
        {COMMON_PORTS.map(({ port, label }) => (
          <button key={port} type="button" onClick={() => onChoose(String(port))}>
            {label}
          </button>
        ))}
      </div>
      <div className="port-entry">
        <label>
          ほかのポート
          <input
            type="number"
            min={LOWEST_PORT}
            max={HIGHEST_PORT}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <button type="submit" className="primary">
          このポートで引く
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          やめる
        </button>
      </div>
    </form>
  );
};
