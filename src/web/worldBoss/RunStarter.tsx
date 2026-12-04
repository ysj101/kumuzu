import { useState } from "react";
import { initialHpSchema } from "../../domain/worldBoss/challenge.ts";
import {
  EXECUTION_MODE_SUMMARY,
  type ConfigurationProblem,
  type ResolvedExecution,
} from "../../domain/worldBoss/configurationResolution.ts";

const DEFAULT_INITIAL_HP = 3;
const MIN_INITIAL_HP = 1;
const INITIAL_HP_STEP = 1;

type ExecutionMode = ResolvedExecution["mode"];

// mode は、図から解決できた実行の形。解決できていなければ null
type RunStarterProps = {
  problems: ConfigurationProblem[];
  mode: ExecutionMode | null;
  busy: boolean;
  onStart: (initialHp: number) => void;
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
    </div>
  );

export const RunStarter = ({ problems, mode, busy, onStart }: RunStarterProps) => {
  const [initialHpText, setInitialHpText] = useState(String(DEFAULT_INITIAL_HP));
  const initialHp = initialHpSchema.safeParse(Number(initialHpText));

  return (
    <section className="run-section" aria-labelledby="start-heading">
      <h2 id="start-heading">図の構成で実行を始める</h2>
      <ConfigurationCheck problems={problems} mode={mode} />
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
      <button
        type="button"
        className="primary"
        disabled={busy || mode === null || !initialHp.success}
        onClick={() => initialHp.success && onStart(initialHp.data)}
      >
        新しい実行を開始
      </button>
    </section>
  );
};
