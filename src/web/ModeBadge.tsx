import { activeRuntime } from "./runtime/activeRuntime.ts";
import { EXECUTION_MODE_LABEL } from "./runtime/executionMode.ts";

export const ModeBadge = () => (
  <span className="mode-badge" aria-label="実行環境">
    {EXECUTION_MODE_LABEL[activeRuntime().mode]}
  </span>
);
