import { activeRuntime } from "./runtime/activeRuntime.ts";
import { EXECUTION_MODE_LABEL } from "./runtime/executionMode.ts";

// 実行環境の名前。ブラウザ内では、障害を再現するために AWS の模倣を止められる（画面の「再試行」で起こし直す）
export const ModeBadge = () => {
  const { mode, stopAws } = activeRuntime();
  return (
    <span className="mode-badge-group">
      <span className="mode-badge" aria-label="実行環境">
        {EXECUTION_MODE_LABEL[mode]}
      </span>
      {stopAws !== null && (
        <button type="button" className="quiet" onClick={stopAws}>
          ブラウザ内の AWS を止める（障害の再現）
        </button>
      )}
    </span>
  );
};
