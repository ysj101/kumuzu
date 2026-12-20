import { ASSESSMENT_LABEL, type Assessment } from "../domain/assessment.ts";
import { presentProgress, type Progress, type Result } from "../domain/progress.ts";
import "./assessment.css";

function Details({ items, inline = false }: { items: readonly Assessment[]; inline?: boolean }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} data-assessment-status={item.status}>
          {inline ? (
            <>
              <span className="assessment-status">{ASSESSMENT_LABEL[item.status]}</span>
              {item.title}
              <p>{item.reason}</p>
            </>
          ) : (
            <details>
              <summary>
                <span className="assessment-status">{ASSESSMENT_LABEL[item.status]}</span>
                <span className="assessment-title">{item.title}</span>
              </summary>
              <p>{item.reason}</p>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export function PreviousResult({
  result,
}: {
  result: Pick<Result, "requirements" | "experiment">;
}) {
  return (
    <section className="assessment past-assessment" aria-label="過去の判定">
      {result.experiment && <Details items={[result.experiment]} />}
      <Details items={result.requirements} />
    </section>
  );
}

export function AssessmentPanel({
  progress,
  notice,
}: {
  progress: Progress;
  notice?: string | undefined;
}) {
  const view = presentProgress(progress);
  const current = view.state === "current" ? view : null;
  const experiment = current?.result.experiment;
  const summary = current?.summary;
  const action = notice ?? view.next?.text;
  const heading = summary
    ? summary.total
      ? `要件の達成状況 ${summary.achieved} / ${summary.total} 達成`
      : "自動判定の対象外"
    : "要件の達成状況";
  return (
    <section
      className="assessment current-assessment"
      data-state={view.state}
      aria-label="要件ごとの達成状況"
    >
      <div className="progress-summary" aria-live="polite" aria-atomic="true">
        <h3 id="current-progress" tabIndex={-1}>
          {heading}
        </h3>
        {experiment && (
          <h4 data-status={experiment.status}>
            {experiment.status === "achieved"
              ? "実験成功"
              : "実験の判定・" + ASSESSMENT_LABEL[experiment.status]}
          </h4>
        )}
        {action ? <p>{action}</p> : summary?.complete && <p>今回の要件をすべて達成しました。</p>}
      </div>
      {experiment && (
        <div className="experiment-result">
          <Details items={[experiment]} />
        </div>
      )}
      {current &&
        (current.result.requirements.length > 4 ? (
          <details
            className="requirement-list"
            open={typeof window !== "undefined" && window.matchMedia("(min-height: 760px)").matches}
          >
            <summary>要件ごとの判定</summary>
            <Details items={current.result.requirements} />
          </details>
        ) : (
          <Details items={current.result.requirements} inline={!!experiment} />
        ))}
      {view.state === "stale" && (
        <details>
          <summary>変更前の結果</summary>
          <PreviousResult result={view.previous} />
        </details>
      )}
    </section>
  );
}
