import { RunIcon } from "../runs/RunIcon.tsx";
import { useState } from "react";
import { initialHpSchema } from "../../domain/worldBoss/challenge.ts";
import {
  EXECUTION_MODE_SUMMARY,
  type ConfigurationProblem,
  type ResolvedExecution,
} from "../../domain/worldBoss/configurationResolution.ts";
import {
  DISPLAY_METHOD_SUMMARY,
  UNDECLARED_REREAD_NOTE,
} from "../../domain/worldBoss/displayResolution.ts";
import {
  EXPERIMENT_MENU,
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
  busy: boolean;
  onStart: (initialHp: number, experiment: MenuExperiment | null) => void;
};

type ConfigurationCheckProps = Pick<RunStarterProps, "problems" | "execution">;

const ResolvedNote = ({ execution: { mode, display } }: { execution: ResolvedExecution }) => (
  <div className="fact fact-observed" data-execution-mode={mode}>
    <p>この図は{EXECUTION_MODE_SUMMARY[mode]}。</p>
    <p data-display-method={display.method}>
      {DISPLAY_METHOD_SUMMARY[display.method]}。
      {display.method === "reread" && !display.declared && `${UNDECLARED_REREAD_NOTE}。`}
    </p>
  </div>
);

const ConfigurationCheck = ({ problems, execution }: ConfigurationCheckProps) =>
  execution !== null ? (
    <ResolvedNote execution={execution} />
  ) : (
    <div className="fact fact-failed" role="status">
      <p>設定不足：この図からは実行先を解決できないので、開始できません。</p>
      <ul className="problem-list">
        {problems.map((problem) => (
          <li key={problem.message} data-node-id={problem.nodeId}>
            {problem.message}
          </li>
        ))}
      </ul>
      <p className="hint">
        キャンバスの上の「{REFERENCE_CONFIGURATION_LABEL.referenceSync}
        を読み込む」で、実行できる構成を読み込めます。
      </p>
    </div>
  );

type ExperimentChoicesProps = Pick<RunStarterProps, "execution" | "busy"> & {
  onChoose: (experiment: MenuExperiment) => void;
};

type ExperimentChoiceProps = ExperimentChoicesProps & { experiment: MenuExperiment };

// 図の構成では観察したい場面が現れない実験は、参照構成を読み込んで始めることを、押す前に示す
const ExperimentChoice = ({ experiment, execution, busy, onChoose }: ExperimentChoiceProps) => {
  const reference = referenceToLoadFor(experiment, execution);
  const name = `${experiment.id}「${experiment.title}」`;
  return (
    <li>
      <button
        type="button"
        className="primary"
        disabled={busy || (reference === null && execution === null)}
        data-experiment-id={experiment.id}
        data-loads-reference={reference ?? "none"}
        onClick={() => onChoose(experiment)}
      >
        {reference === null
          ? `${name}を始める`
          : `${REFERENCE_CONFIGURATION_LABEL[reference]}を読み込んで、${name}を始める`}
      </button>
      <p className="hint">
        初期HP {experiment.procedure.initialHp}。{experiment.question}
      </p>
      {experiment.setting !== null && (
        <p className="hint" data-experiment-setting={experiment.id}>
          {experiment.setting.requirement}で流す実験です。
          {reference === null
            ? "いまの図はこれに合うので、図の構成のまま始めます。"
            : `いまの図はこれに合わないので、図を${REFERENCE_CONFIGURATION_LABEL[reference]}に置き換えてから始めます。`}
        </p>
      )}
    </li>
  );
};

const ExperimentChoices = (props: ExperimentChoicesProps) => (
  <ul className="experiment-list" aria-label="実験メニュー">
    {EXPERIMENT_MENU.map((experiment) => (
      <ExperimentChoice key={experiment.id} experiment={experiment} {...props} />
    ))}
  </ul>
);

export const RunStarter = ({ problems, execution, busy, onStart }: RunStarterProps) => {
  const [initialHpText, setInitialHpText] = useState(String(DEFAULT_INITIAL_HP));
  const initialHp = initialHpSchema.safeParse(Number(initialHpText));
  const blocked = busy || execution === null;

  return (
    <section className="run-section" aria-labelledby="start-heading">
      <h2 id="start-heading">
        <RunIcon name="input" />
        図の構成で実験を始める
      </h2>
      <ConfigurationCheck problems={problems} execution={execution} />
      <p className="hint">
        実験を選ぶと、新しい実行を始めて、手順の準備（保留の仕掛け）まで済ませます。続きは、案内を見ながら自分の手で進めます。
      </p>
      <div className="start-choices">
        <ExperimentChoices
          execution={execution}
          busy={busy}
          onChoose={(experiment) => onStart(experiment.procedure.initialHp, experiment)}
        />
        <div className="manual-start">
          <button
            type="button"
            className="quiet"
            disabled={blocked || !initialHp.success}
            onClick={() => initialHp.success && onStart(initialHp.data, null)}
          >
            案内なしで新しい実行を開始
          </button>
          <label className="field">
            <span>ボスの初期HP（正の整数）</span>
            <input
              type="number"
              min={MIN_INITIAL_HP}
              step={INITIAL_HP_STEP}
              value={initialHpText}
              onChange={(event) => setInitialHpText(event.target.value)}
            />
          </label>
        </div>
      </div>
    </section>
  );
};
