import { useState } from "react";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../../domain/worldBoss/configurationEditing.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../../domain/worldBoss/configurationSnapshot.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { ActiveRunPanel } from "./ActiveRunPanel.tsx";
import { ConfigurationCanvas } from "./ConfigurationCanvas.tsx";
import { RunStarter } from "./RunStarter.tsx";
import { TallyWorkerSection } from "./TallyWorkerSection.tsx";
import { TroubleNotice } from "./TroubleNotice.tsx";
import { useWorldBossRun } from "./useWorldBossRun.ts";
import { WorldBossBrief } from "./WorldBossBrief.tsx";
import "./worldBoss.css";

// 左からお題、構成、実行と観察。実行と観察の列は、区画（run-section）を縦に足していく
export const WorldBossWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const environment = useExecutionEnvironment();
  const [configuration, setConfiguration] = useState<WorldBossConfiguration>(INITIAL_CONFIGURATION);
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
      <div className="workbench-columns">
        <WorldBossBrief />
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
            onStart={(initialHp) => void worldBossRun.start(initialHp, configuration)}
          />
          {worldBossRun.trouble !== null && <TroubleNotice trouble={worldBossRun.trouble} />}
          {worldBossRun.active !== null && (
            <ActiveRunPanel
              active={worldBossRun.active}
              current={snapshot}
              busy={worldBossRun.busy}
              onAttack={(playerId) => void worldBossRun.attack(playerId)}
            />
          )}
          {worldBossRun.active !== null && <TallyWorkerSection run={worldBossRun.active.run} />}
        </section>
      </div>
    </div>
  );
};
