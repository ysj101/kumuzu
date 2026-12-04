import {
  experimentGuideOf,
  type GuideRecord,
  type GuideStep,
} from "../../domain/worldBoss/experimentGuide.ts";
import type { ResolvedExecution } from "../../domain/worldBoss/configurationResolution.ts";
import type { MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";

type StepState = "done" | "skipped" | "next" | "later";

const STEP_MARK: Record<StepState, string> = { done: "済", skipped: "―", next: "次", later: "" };

const stateOf = (step: GuideStep, index: number, nextStepIndex: number | null): StepState => {
  if (step.inapplicableReason !== null) {
    return "skipped";
  }
  if (step.done) {
    return "done";
  }
  return index === nextStepIndex ? "next" : "later";
};

// execution は、その実行の形。この形では適用できない手順は、理由を添えて飛ばす
type ExperimentGuideProps = {
  experiment: MenuExperiment;
  record: GuideRecord;
  execution: ResolvedExecution | undefined;
};

export const ExperimentGuide = ({ experiment, record, execution }: ExperimentGuideProps) => {
  const guide = experimentGuideOf(experiment.procedure.steps, record, execution);
  return (
    <section className="run-section guide" aria-labelledby="guide-heading">
      <h2 id="guide-heading">
        {experiment.id}「{experiment.title}」の進め方
      </h2>
      <p className="guide-question">予想してから進める：{experiment.question}</p>
      <ol className="guide-steps">
        {guide.steps.map((step, index) => {
          const state = stateOf(step, index, guide.nextStepIndex);
          return (
            <li key={`${index}:${step.instruction}`} data-state={state}>
              <span className="guide-mark">{STEP_MARK[state]}</span>
              <span>
                {step.instruction}
                {step.automatic && step.done && "（実験を選んだときに済ませました）"}
                {step.inapplicableReason !== null && (
                  <span className="guide-skipped">
                    適用不能なので行いません：{step.inapplicableReason}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {guide.nextStepIndex === null && (
        <p className="fact fact-observed" data-guide-finished="true">
          手順はすべて済みました。観察パネルと「押した順・確定した順」を見比べ、予想と違ったところを探してください。
        </p>
      )}
    </section>
  );
};
