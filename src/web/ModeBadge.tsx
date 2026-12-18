import { activeRuntime } from "./runtime/activeRuntime.ts";
import { EXECUTION_MODE_LABEL } from "./runtime/executionMode.ts";

// ブラウザ内の実行環境はターミナルを開いたときに表示する。
export const ModeBadge = () => {
  const { mode } = activeRuntime();
  if (mode === "browser") return null;

  return (
    <span className="mode-badge" aria-label="実行環境">
      {EXECUTION_MODE_LABEL[mode]}
    </span>
  );
};
