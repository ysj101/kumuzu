import { useState } from "react";

type NameFieldProps = { label: string; onRename: (label: string) => void };

export const NameField = ({ label, onRename }: NameFieldProps) => {
  const [draft, setDraft] = useState(label);
  return (
    <input
      className="node-name"
      aria-label="名前"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      // 入力途中の文字列ごとに構成を変えないよう、確定してから反映する
      onBlur={() => onRename(draft)}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
    />
  );
};
