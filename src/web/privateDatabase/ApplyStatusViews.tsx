import type { AppliedStep } from "../../domain/privateDatabase/applyResult.ts";
import type { ApplyProgress, ElementStatus } from "./applyStatus.ts";

const STEP_MARK: Record<AppliedStep["outcome"], string> = {
  done: "済",
  failed: "失敗",
  skipped: "未実行",
};

const labelOf = (status: ElementStatus): string => {
  switch (status.state) {
    case "pending":
      return status.replacing ? "入れ替え中…" : "作成中…";
    case "available":
      return status.replacedResourceIds.length > 0 ? "入れ替え済み" : "利用可能";
    case "failed":
      return "失敗";
  }
};

const detailOf = (status: ElementStatus): string | undefined => {
  if (status.state === "failed") return status.reason;
  if (status.state === "pending") return undefined;
  const [replaced] = status.replacedResourceIds;
  return replaced === undefined
    ? status.resourceId
    : `EC2 はサブネットを移せないので、${replaced} を終了して ${status.resourceId} を起動しました`;
};

// 枠の見出しとカードに収まるよう、状態を一語で示す。リソース ID と失敗の理由は title で読める
export const ElementStatusBadge = ({ status }: { status: ElementStatus }) => (
  <span className="apply-status" data-state={status.state} title={detailOf(status)}>
    {labelOf(status)}
  </span>
);

const StepList = ({ steps, open }: { steps: AppliedStep[]; open: boolean }) => (
  <details open={open}>
    <summary>反映の手順</summary>
    <ol className="apply-steps">
      {steps.map((step, index) => (
        <li key={index} data-outcome={step.outcome}>
          <span className="apply-step-mark">{STEP_MARK[step.outcome]}</span>
          {step.description}
        </li>
      ))}
    </ol>
  </details>
);

const RetryButton = ({ onRetry }: { onRetry: () => void }) => (
  <button type="button" className="quiet" onClick={onRetry}>
    再試行
  </button>
);

const ProgressMessage = ({ progress }: { progress: ApplyProgress }) => {
  switch (progress.state) {
    case "idle":
      return null;
    case "applying":
      return (
        <p>
          エミュレーターへ反映しています…
          {progress.replacing.length > 0 &&
            `（EC2 はサブネットを移せないので、${progress.replacing.join("・")} は終了してから新しいサブネットで起動し直します）`}
        </p>
      );
    case "unrequested":
    case "unread":
      return <p>反映できませんでした：{progress.reason}</p>;
    case "applied":
      return (
        <p>
          {progress.steps.length === 0
            ? "エミュレーターは図のとおりです"
            : `エミュレーターへ反映しました（${progress.steps.length} 手順）`}
        </p>
      );
    case "stopped":
      return (
        <p>
          {progress.steps.length} 手順のうち {progress.doneCount} 手順まで反映し、
          {progress.failedAt + 1} 手順目で止まりました：{progress.reason}
        </p>
      );
  }
};

// 反映の進み具合。応答が返るまで途中は分からないので、反映中か、どこまで反映できたかを示す
export const ApplyProgressNotice = ({
  progress,
  onRetry,
}: {
  progress: ApplyProgress;
  onRetry: () => void;
}) => {
  if (progress.state === "idle") return null;
  const failed = ["unrequested", "unread", "stopped"].includes(progress.state);
  return (
    <section
      className="apply-progress"
      data-state={progress.state}
      aria-label="エミュレーターへの反映"
      role="status"
    >
      <div className="apply-progress-message">
        <ProgressMessage progress={progress} />
        {failed && <RetryButton onRetry={onRetry} />}
      </div>
      {(progress.state === "applied" || progress.state === "stopped") &&
        progress.steps.length > 0 && (
          <StepList steps={progress.steps} open={progress.state === "stopped"} />
        )}
    </section>
  );
};
