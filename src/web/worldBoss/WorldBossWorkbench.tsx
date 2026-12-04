import { useState } from "react";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../../domain/worldBoss/configurationEditing.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../../domain/worldBoss/configurationSnapshot.ts";
import { referenceToLoadFor, type MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
import { REFERENCE_CONFIGURATIONS } from "../../domain/worldBoss/referenceConfigurations.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { ConfigurationCanvas } from "./ConfigurationCanvas.tsx";
import { DeclarationForm, EMPTY_DECLARATION } from "./DeclarationForm.tsx";
import { MatchBoard } from "./MatchBoard.tsx";
import { RunStarter } from "./RunStarter.tsx";
import { RunSummary } from "./RunSummary.tsx";
import { TallyWorkerSection } from "./TallyWorkerSection.tsx";
import { TroubleNotice } from "./TroubleNotice.tsx";
import { useWorldBossRun } from "./useWorldBossRun.ts";
import { WorldBossBrief } from "./WorldBossBrief.tsx";
import "./worldBoss.css";

// 左からお題と宣言、構成、実行と観察。実行と観察の列は、区画（run-section）を縦に足していく
export const WorldBossWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const environment = useExecutionEnvironment();
  const [configuration, setConfiguration] = useState<WorldBossConfiguration>(INITIAL_CONFIGURATION);
  const [declaration, setDeclaration] = useState(EMPTY_DECLARATION);
  const worldBossRun = useWorldBossRun();
  const snapshot = snapshotConfiguration(configuration);
  const resolution = resolveConfiguration(snapshot);
  const problems = resolution.status === "unresolved" ? resolution.problems : [];
  const execution = resolution.status === "resolved" ? resolution.execution : null;
  const { reloadRecord } = worldBossRun;

  // 図の構成では観察したい場面が現れない実験は、参照構成を図に読み込んでから始める
  const start = (initialHp: number, experiment: MenuExperiment | null) => {
    const reference = experiment === null ? null : referenceToLoadFor(experiment, execution);
    const chosen = reference === null ? configuration : REFERENCE_CONFIGURATIONS[reference];
    setConfiguration(chosen);
    void worldBossRun.start(initialHp, chosen, experiment);
  };

  return (
    <div className="workbench">
      <header className="topbar">
        <span className="wordmark">kumuzu</span>
        <button type="button" className="quiet" onClick={onLeave}>
          お題を選び直す
        </button>
      </header>
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns world-boss-columns">
        <WorldBossBrief>
          <DeclarationForm draft={declaration} onChange={setDeclaration} />
        </WorldBossBrief>
        <ConfigurationCanvas
          configuration={configuration}
          problems={problems}
          onChange={setConfiguration}
        />
        <section className="run-area" aria-label="実行と観察">
          <RunStarter
            problems={problems}
            execution={execution}
            busy={worldBossRun.busy}
            onStart={start}
          />
          {worldBossRun.trouble !== null && <TroubleNotice trouble={worldBossRun.trouble} />}
          {worldBossRun.active !== null && (
            <>
              <RunSummary run={worldBossRun.active.run} current={snapshot} />
              <TallyWorkerSection run={worldBossRun.active.run} onOperated={reloadRecord} />
              <MatchBoard active={worldBossRun.active} match={worldBossRun} />
            </>
          )}
        </section>
      </div>
    </div>
  );
};
