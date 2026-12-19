import { useState } from "react";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import { EMPTY_BATTLE_DESIGN, forExecution } from "./designDraft.ts";
import {
  EXECUTION_MODE_LABEL,
  resolveConfiguration,
} from "../../domain/worldBoss/configurationResolution.ts";
import {
  isSameWorldBossConfiguration,
  snapshotConfiguration,
} from "../../domain/worldBoss/configurationSnapshot.ts";
import { DISPLAY_METHOD_LABEL } from "../../domain/worldBoss/displayResolution.ts";
import { referenceToLoadFor, type MenuExperiment } from "../../domain/worldBoss/experimentMenu.ts";
import { REFERENCE_CONFIGURATIONS } from "../../domain/worldBoss/referenceConfigurations.ts";
import { EMPTY_DECLARATION, runDeclarationOf } from "../../domain/worldBoss/runDeclaration.ts";
import type { RunRecord } from "../../domain/worldBoss/runRecords.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { ConfigurationCanvas } from "./ConfigurationCanvas.tsx";
import { DeclarationForm } from "./DeclarationForm.tsx";
import { FirstBattle } from "./FirstBattle.tsx";
import { MatchBoard } from "./MatchBoard.tsx";
import { RunComparisonView } from "./RunComparisonView.tsx";
import { RunHistory, type ComparedPair, type RerunTarget } from "./RunHistory.tsx";
import { RunStarter } from "./RunStarter.tsx";
import { RunSummary } from "./RunSummary.tsx";
import { TallyWorkerSection } from "./TallyWorkerSection.tsx";
import { TroubleNotice } from "./TroubleNotice.tsx";
import { useWorldBossRun } from "./useWorldBossRun.ts";
import { WorldBossAssessments } from "./WorldBossAssessments.tsx";
import { WorldBossBrief } from "./WorldBossBrief.tsx";
import "./worldBoss.css";

const NOTHING_COMPARED: ComparedPair = { leftRunId: null, rightRunId: null };

const recordOf = (records: RunRecord[] | null, runId: RunId | null): RunRecord | undefined =>
  records?.find(({ run }) => run.runId === runId);

// 左からお題と宣言、構成、実行と観察。実行と観察の列は、区画（run-section）を縦に足していく
export const WorldBossWorkbench = ({
  onLeave,
  advanced,
  onExample,
  onExplore,
}: {
  onLeave: () => void;
  advanced: boolean;
  onExample: () => void;
  onExplore: () => void;
}) => {
  const environment = useExecutionEnvironment();
  const [configuration, setConfiguration] = useState<WorldBossConfiguration>(EMPTY_BATTLE_DESIGN);
  const [declaration, setDeclaration] = useState(EMPTY_DECLARATION);
  const [pair, setPair] = useState<ComparedPair>(NOTHING_COMPARED);
  const worldBossRun = useWorldBossRun();
  const snapshot = snapshotConfiguration(forExecution(configuration));
  const resolution = resolveConfiguration(snapshot);
  const problems = resolution.status === "unresolved" ? resolution.problems : [];
  const execution = resolution.status === "resolved" ? resolution.execution : null;
  const { active, records, reloadRecord } = worldBossRun;
  const drawnSummary =
    execution === null
      ? null
      : `${EXECUTION_MODE_LABEL[execution.mode]}・${DISPLAY_METHOD_LABEL[execution.display.method]}`;
  const left = recordOf(records, pair.leftRunId);
  const right = recordOf(records, pair.rightRunId);
  const currentRun =
    active && isSameWorldBossConfiguration(active.run.configuration, snapshot) ? active : null;
  const ended = active !== null && active.run.endedAt !== null;

  // 図の構成では観察したい場面が現れない実験は、参照構成を図に読み込んでから始める
  const start = (initialHp: number, experiment: MenuExperiment | null) => {
    const reference = experiment === null ? null : referenceToLoadFor(experiment, execution);
    const chosen = reference === null ? configuration : REFERENCE_CONFIGURATIONS[reference];
    setConfiguration(chosen);
    void worldBossRun.start(
      initialHp,
      forExecution(chosen),
      runDeclarationOf(declaration),
      experiment,
    );
  };

  // 流し直したら、元の実行と新しい実行を比較に並べる
  const rerun = async (sourceRunId: RunId, target: RerunTarget) => {
    const chosen = target === "drawn" ? configuration : REFERENCE_CONFIGURATIONS[target];
    setConfiguration(chosen);
    const report = await worldBossRun.rerun(sourceRunId, {
      configuration: forExecution(chosen),
      declaration: runDeclarationOf(declaration),
    });
    if (report !== null) {
      setPair({ leftRunId: report.sourceRunId, rightRunId: report.runId });
    }
  };

  if (!advanced)
    return (
      <FirstBattle
        environment={environment}
        onLeave={onLeave}
        session={worldBossRun}
        onExplore={onExplore}
      />
    );

  return (
    <div className="workbench world-boss-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns world-boss-columns">
        <WorldBossBrief
          onExample={onExample}
          assessment={
            currentRun && (
              <WorldBossAssessments
                key={currentRun.run.runId}
                run={currentRun.run}
                record={currentRun.record}
                experimentId={currentRun.experiment?.id}
              />
            )
          }
        >
          <DeclarationForm draft={declaration} onChange={setDeclaration} />
        </WorldBossBrief>
        <ConfigurationCanvas configuration={configuration} onChange={setConfiguration} />
        <section className="run-area" aria-label="実行と観察">
          <RunStarter
            environment={environment.state}
            problems={problems}
            execution={execution}
            busy={worldBossRun.busy}
            onStart={start}
          />
          {worldBossRun.trouble !== null && <TroubleNotice trouble={worldBossRun.trouble} />}
          {active !== null && (
            <>
              <RunSummary
                run={active.run}
                current={snapshot}
                busy={worldBossRun.busy}
                onEnd={() => void worldBossRun.endActive()}
              />
              {currentRun && execution?.mode === "async" && !ended && (
                <TallyWorkerSection run={active.run} onOperated={reloadRecord} />
              )}
              {currentRun ? (
                <MatchBoard
                  active={active}
                  match={{ ...worldBossRun, busy: worldBossRun.busy || ended }}
                />
              ) : (
                <p>変更した図で攻撃するには、新しく実行を開始してください。</p>
              )}
            </>
          )}
          {(records?.length !== 0 || worldBossRun.rerunReport) && (
            <details className="run-section boss-history">
              <summary>実行履歴・比較</summary>
              <RunHistory
                records={records}
                activeRunId={active?.run.runId ?? null}
                drawnSummary={drawnSummary}
                busy={worldBossRun.busy}
                pair={pair}
                rerunReport={worldBossRun.rerunReport}
                onSelect={(side, runId) => setPair({ ...pair, [side]: runId })}
                onRerun={(sourceRunId, target) => void rerun(sourceRunId, target)}
                onReload={() => void reloadRecord()}
              />
              {left !== undefined && right !== undefined && (
                <RunComparisonView
                  left={left}
                  right={right}
                  onClose={() => setPair(NOTHING_COMPARED)}
                />
              )}
            </details>
          )}
        </section>
      </div>
    </div>
  );
};
