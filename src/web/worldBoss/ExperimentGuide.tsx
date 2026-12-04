import {
  experimentGuideOf,
  type GuideRecord,
  type GuideStep,
} from "../../domain/worldBoss/experimentGuide.ts";
import type { MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";

type StepState = "done" | "next" | "later";

const STEP_MARK: Record<StepState, string> = { done: "済", next: "次", later: "" };

const stateOf = (step: GuideStep, index: number, nextStepIndex: number | null): StepState => {
  if (step.done) {
    return "done";
  }
  return index === nextStepIndex ? "next" : "later";
};

type ExperimentGuideProps = { experiment: MenuExperiment; record: GuideRecord };

export const ExperimentGuide = ({ experiment, record }: ExperimentGuideProps) => {
  const guide = experimentGuideOf(experiment.procedure.steps, record);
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
            <li key={step.instruction} data-state={state}>
              <span className="guide-mark">{STEP_MARK[state]}</span>
              <span>
                {step.instruction}
                {step.automatic && step.done && "（実験を選んだときに済ませました）"}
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
