import { useState } from "react";
import { initialHpSchema } from "../../domain/worldBoss/challenge.ts";
import {
  EXECUTION_MODE_SUMMARY,
  type ConfigurationProblem,
  type ResolvedExecution,
} from "../../domain/worldBoss/configurationResolution.ts";
import { EXPERIMENT_MENU, type MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
import { REFERENCE_CONFIGURATION_LABEL } from "../../domain/worldBoss/referenceConfigurations.ts";

const DEFAULT_INITIAL_HP = 3;
const MIN_INITIAL_HP = 1;
const INITIAL_HP_STEP = 1;

type ExecutionMode = ResolvedExecution["mode"];

// mode は、図から解決できた実行の形。解決できていなければ null
type RunStarterProps = {
  problems: ConfigurationProblem[];
  mode: ExecutionMode | null;
  busy: boolean;
  onStart: (initialHp: number, experiment: MenuExperiment | null) => void;
};

type ConfigurationCheckProps = { problems: ConfigurationProblem[]; mode: ExecutionMode | null };

const ConfigurationCheck = ({ problems, mode }: ConfigurationCheckProps) =>
  mode !== null ? (
    <p className="fact fact-observed" data-execution-mode={mode}>
      この図は{EXECUTION_MODE_SUMMARY[mode]}。
    </p>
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

type ExperimentChoicesProps = { disabled: boolean; onChoose: (experiment: MenuExperiment) => void };

const ExperimentChoices = ({ disabled, onChoose }: ExperimentChoicesProps) => (
  <ul className="experiment-list" aria-label="実験メニュー">
    {EXPERIMENT_MENU.map((experiment) => (
      <li key={experiment.id}>
        <button
          type="button"
          className="primary"
          disabled={disabled}
          data-experiment-id={experiment.id}
          onClick={() => onChoose(experiment)}
        >
          {experiment.id}「{experiment.title}」を始める
        </button>
        <p className="hint">
          初期HP {experiment.procedure.initialHp}。{experiment.question}
        </p>
      </li>
    ))}
  </ul>
);

export const RunStarter = ({ problems, mode, busy, onStart }: RunStarterProps) => {
  const [initialHpText, setInitialHpText] = useState(String(DEFAULT_INITIAL_HP));
  const initialHp = initialHpSchema.safeParse(Number(initialHpText));
  const blocked = busy || mode === null;

  return (
    <section className="run-section" aria-labelledby="start-heading">
      <h2 id="start-heading">図の構成で実験を始める</h2>
      <ConfigurationCheck problems={problems} mode={mode} />
      <p className="hint">
        実験を選ぶと、新しい実行を始めて、手順の準備（保留の仕掛け）まで済ませます。続きは、案内を見ながら自分の手で進めます。
      </p>
      <div className="start-choices">
        <ExperimentChoices
          disabled={blocked}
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
