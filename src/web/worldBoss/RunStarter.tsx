import type { ExecutionEnvironment } from "../runtime/executionEnvironment.ts";
import { RunIcon } from "../RunIcon.tsx";
import { useState } from "react";
import { initialHpSchema } from "../../domain/worldBoss/challenge.ts";
import {
  EXECUTION_MODE_LABEL,
  type ConfigurationProblem,
  type ResolvedExecution,
} from "../../domain/worldBoss/configurationResolution.ts";
import { DISPLAY_METHOD_LABEL } from "../../domain/worldBoss/displayResolution.ts";
import {
  EXPERIMENT_MENU,
  E2_LAST_HIT_EXPERIMENT,
  referenceToLoadFor,
  type MenuExperiment,
} from "../../domain/worldBoss/experimentMenu.ts";
import { REFERENCE_CONFIGURATION_LABEL } from "../../domain/worldBoss/referenceConfigurations.ts";

const DEFAULT_INITIAL_HP = 3;
const MIN_INITIAL_HP = 1;
const INITIAL_HP_STEP = 1;

// execution は、図から解決できた実行の形。解決できていなければ null
type RunStarterProps = {
  problems: ConfigurationProblem[];
  execution: ResolvedExecution | null;
  activeExperimentId?: string;
  busy: boolean;
  environment: ExecutionEnvironment["state"];
  onStart: (initialHp: number, experiment: MenuExperiment | null) => void;
};

const ProblemList = ({ problems }: { problems: ConfigurationProblem[] }) => {
  const label = problems.every((problem) => problem.kind === "missingConnection")
    ? "接続不足"
    : "接続を確認";
  return (
    <details className="boss-problems">
      <summary>
        {label} {problems.length}件・ヒントを見る
      </summary>
      <ul className="problem-list">
        {problems.map((problem) => (
          <li key={problem.message}>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                const card =
                  document.getElementById(`boss-card-${problem.nodeId}`) ??
                  document.getElementById(`boss-part-${problem.nodeId}`);
                card?.focus({ preventScroll: true });
                card?.scrollIntoView({ block: "center", inline: "center" });
              }}
            >
              {problem.message}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
};

export const RunStarter = ({
  problems,
  execution,
  busy,
  activeExperimentId,
  environment,
  onStart,
}: RunStarterProps) => {
  const [choice, setChoice] = useState(E2_LAST_HIT_EXPERIMENT.id);
  const [initialHpText, setInitialHpText] = useState(String(DEFAULT_INITIAL_HP));
  const experiment = EXPERIMENT_MENU.find((item) => item.id === choice) ?? null;
  const reference = experiment && referenceToLoadFor(experiment, execution);
  const initialHp = initialHpSchema.safeParse(
    experiment?.procedure.initialHp ?? Number(initialHpText),
  );
  const blocked =
    environment !== "ready" || busy || (!execution && !reference) || !initialHp.success;
  return (
    <section className="run-section boss-starter" aria-labelledby="start-heading">
      <div className="boss-start-row">
        <h2 id="start-heading">
          <RunIcon name="input" />
          実験
        </h2>
        <select
          aria-label="実験メニュー"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
        >
          {EXPERIMENT_MENU.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
          <option value="manual">自由に試す</option>
        </select>
        {experiment ? (
          <span>初期HP {experiment.procedure.initialHp}</span>
        ) : (
          <label>
            初期HP{" "}
            <input
              aria-label="ボスの初期HP"
              type="number"
              min={MIN_INITIAL_HP}
              step={INITIAL_HP_STEP}
              value={initialHpText}
              onChange={(event) => setInitialHpText(event.target.value)}
            />
          </label>
        )}
        {execution && !reference && (
          <span data-execution-mode={execution.mode} data-display-method={execution.display.method}>
            {EXECUTION_MODE_LABEL[execution.mode]}・{DISPLAY_METHOD_LABEL[execution.display.method]}
            {execution.display.method === "reread" && !execution.display.declared && "（既定）"}
          </span>
        )}
      </div>
      {experiment && experiment.id !== activeExperimentId && (
        <p className="hint">{experiment.question}</p>
      )}
      <div className="boss-start-row">
        {!execution && !reference && <ProblemList problems={problems} />}
        {reference && (
          <strong role="status">
            今の図を{REFERENCE_CONFIGURATION_LABEL[reference]}に置き換えます。
          </strong>
        )}
        {environment !== "ready" && (
          <span role="status">
            {environment === "unavailable"
              ? "実行環境に接続できません。画面上部を確認してください。"
              : "実行環境を準備中…"}
          </span>
        )}
        {!initialHp.success && <span role="alert">初期HPは正の整数で入力してください。</span>}
        <button
          type="button"
          className="primary"
          disabled={blocked}
          data-experiment-id={experiment?.id}
          data-loads-reference={reference ?? "none"}
          onClick={() => initialHp.success && onStart(initialHp.data, experiment)}
        >
          {reference ? "置き換えて開始" : "実験を始める"}
        </button>
      </div>
    </section>
  );
};
