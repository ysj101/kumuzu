import { useState } from "react";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../../domain/worldBoss/configurationEditing.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../../domain/worldBoss/configurationSnapshot.ts";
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
            mode={resolution.status === "resolved" ? resolution.execution.mode : null}
            busy={worldBossRun.busy}
            onStart={(initialHp, experiment) =>
              void worldBossRun.start(initialHp, configuration, experiment)
            }
          />
          {worldBossRun.trouble !== null && <TroubleNotice trouble={worldBossRun.trouble} />}
          {worldBossRun.active !== null && (
            <>
              <RunSummary run={worldBossRun.active.run} current={snapshot} />
              <TallyWorkerSection run={worldBossRun.active.run} />
              <MatchBoard active={worldBossRun.active} match={worldBossRun} />
            </>
          )}
        </section>
      </div>
    </div>
  );
};
