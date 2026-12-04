import type { ElementStatus } from "./elementStatus.ts";

type StatusLineProps = { status: ElementStatus; availableLabel: string; onRetry: () => void };

export const StatusLine = ({ status, availableLabel, onRetry }: StatusLineProps) => {
  if (status.state === "pending") {
    return <p className="status status-pending">作成中…</p>;
  }
  if (status.state === "available") {
    return (
      <p className="status status-available">
        {availableLabel}
        {status.resourceName !== null && <code>{status.resourceName}</code>}
      </p>
    );
  }
  return (
    <div className="status status-failed">
      <p>失敗：{status.reason}</p>
      <button type="button" className="quiet" onClick={onRetry}>
        再試行
      </button>
    </div>
  );
};
