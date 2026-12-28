import type { ReactElement, ReactNode } from "react";
import { presentProgress, type Grading } from "../domain/progress.ts";
import { AssessmentPanel } from "./AssessmentPanel.tsx";
import { Celebration } from "./Celebration.tsx";

type WorkbenchProps = Grading & {
  brief: ReactElement;
  design: ReactElement;
  controls: ReactNode;
  busy?: boolean;
  observations?: ReactNode;
  history?: ReactNode;
  layout?: "columns" | "lesson";
  columnsClass?: string;
  runClass?: string;
  runLabel?: string;
  environment: "checking" | "ready" | "preparing" | "unavailable";
};

function jump(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center" });
}

export function ChallengeWorkbench(props: WorkbenchProps) {
  const { layout = "columns", brief, design, controls, observations, history, environment } = props;
  const auto = props.grading === "automatic" ? props : null;
  const view = auto && presentProgress(auto.progress);
  const current = view?.state === "current" ? view.result : null;
  const experiment = auto?.celebrate === "experiment";
  const notice =
    environment === "unavailable"
      ? "画面上部の案内に沿って実行環境を復旧してください。"
      : environment === "preparing" || environment === "checking"
        ? "実行環境を準備しています。"
        : undefined;
  const focusTarget =
    !notice && view?.next && "targetId" in view.next ? view.next.targetId : undefined;
  const toStatus = auto && (
    <button className="progress-jump quiet" type="button" onClick={() => jump("current-progress")}>
      達成状況へ
    </button>
  );
  return (
    <div
      className={
        layout === "columns" ? "workbench-columns " + (props.columnsClass ?? "") : "lesson-flow"
      }
      data-workbench={props.grading}
    >
      {brief}
      {toStatus}
      {design}
      <section
        className={(layout === "columns" ? "run-area " : "") + (props.runClass ?? "")}
        data-execution=""
        aria-label={props.runLabel ?? "実行と観察"}
      >
        {auto && (
          <>
            <Celebration
              stage={experiment ? "experiment" : auto.scope}
              assessments={
                experiment
                  ? current?.experiment
                    ? [current.experiment]
                    : []
                  : (current?.requirements ?? [])
              }
              attempt={auto.celebrate === "none" ? undefined : current?.attemptId}
            />
            <AssessmentPanel progress={auto.progress} notice={notice} />
            <button
              className="progress-jump quiet"
              type="button"
              onClick={() => jump(focusTarget ?? "challenge-controls")}
            >
              操作へ
            </button>
          </>
        )}
        <div
          id="challenge-controls"
          tabIndex={-1}
          aria-busy={props.busy ?? view?.state === "pending"}
        >
          {!auto && props.busy && <p role="status">実行結果を確認しています。</p>}
          {controls}
        </div>
        {observations}
        {toStatus}
        {history}
      </section>
    </div>
  );
}
