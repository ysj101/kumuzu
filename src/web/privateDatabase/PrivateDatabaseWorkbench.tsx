import { Celebration } from "../Celebration.tsx";
import { assessPrivateDatabase } from "../../domain/privateDatabase/assessment.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";
import { databaseObservationOf } from "./assessmentObservation.ts";
import { databaseChoices, type DatabaseRoles } from "../../domain/privateDatabase/roles.ts";
import { DatabaseRolePanel } from "./DatabaseRolePanel.tsx";
import { clearDiagram, readDiagram, saveDiagram } from "./diagramRecovery.ts";
import { useEffect, useState } from "react";
import { privateDatabaseChallenge } from "../../domain/privateDatabase/challenge.ts";
import { EMPTY_CONFIGURATION } from "./configurationEditing.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { RequirementPanel } from "../RequirementPanel.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { applyProgressOf, resourceKeyOf } from "./applyStatus.ts";
import { AreaCanvas } from "./AreaCanvas.tsx";
import { ReadBackPanel } from "./ReadBackPanel.tsx";
import { useAppliedConfiguration } from "./useAppliedConfiguration.ts";
import { useReadBackHistory } from "./useReadBackHistory.ts";
import "./privateDatabase.css";

const REQUIREMENT_NOTE =
  "インターネットから Web へ、Web から DB へ矢印を引いてください。\n役割が決まると、アプリが設定を読み戻し、3つの通信条件を自動で確認します。\n実際の通信は行いません。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [saved] = useState(readDiagram);
  useEffect(() => {
    clearDiagram();
  }, []);
  const [configuration, setConfiguration] = useState(saved?.configuration ?? EMPTY_CONFIGURATION);
  const [saveFailed, setSaveFailed] = useState(false);
  const [followUp, setFollowUp] = useState(saved?.followUp ?? false);
  const [selectedRoles, setSelectedRoles] = useState<Partial<DatabaseRoles>>(
    saved?.selectedRoles ?? {},
  );
  const choices = databaseChoices(configuration, selectedRoles);
  const roles = { webId: choices.web.id, databaseId: choices.database.id };
  const environment = useExecutionEnvironment();
  const environmentReady = environment.state === "ready";
  const application = useAppliedConfiguration(configuration, environmentReady);
  const progress = applyProgressOf(application.applied, configuration);
  const readBackHistory = useReadBackHistory(
    configuration,
    roles,
    environmentReady && progress.state === "applied",
  );
  const assessments = assessPrivateDatabase(
    configuration,
    roles,
    databaseObservationOf(
      configuration,
      readBackHistory,
      application.applied,
      environmentReady,
      roles,
    ),
    followUp,
  );
  return (
    <div className="workbench private-database-workbench">
      {/* 管理画面の追加要件は自動判定の対象外。 */}
      <Celebration
        assessments={assessments}
        stage={followUp ? "extra" : "basic"}
        attempt={followUp ? undefined : JSON.stringify([resourceKeyOf(configuration), roles])}
      />
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      {environmentReady && progress.state === "unread" && progress.moduleLoadFailed && (
        <div className="environment-notice" role="alert">
          <div>
            <p>
              通信が途切れたか、ページが更新された可能性があります。接続を確認して再試行してください。
            </p>
            <p>
              解決しない場合は、構成図を保存してページを更新できます。更新後は図を再反映します。メッセージや
              DB の実行状態は復元されません。
            </p>
            {saveFailed && <p>構成図を保存できませんでした。ページを更新すると図が失われます。</p>}
          </div>
          <button
            type="button"
            onClick={() => {
              if (saveDiagram({ configuration, selectedRoles, followUp })) window.location.reload();
              else setSaveFailed(true);
            }}
          >
            図を保存して更新
          </button>
          {saveFailed && (
            <button type="button" onClick={() => window.location.reload()}>
              保存せずに更新
            </button>
          )}
        </div>
      )}
      <div className="workbench-columns">
        <RequirementPanel
          challenge={privateDatabaseChallenge}
          routes={privateDatabaseChallenge.routes}
          followUp={followUp}
          onChangeStep={setFollowUp}
          note={REQUIREMENT_NOTE}
        >
          <AssessmentPanel assessments={assessments} />
        </RequirementPanel>
        <AreaCanvas
          configuration={configuration}
          application={application}
          onChange={(next) => {
            const nextChoices = databaseChoices(next, selectedRoles);
            setSelectedRoles({
              webId: nextChoices.web.manual,
              databaseId: nextChoices.database.manual,
            });
            if (resourceKeyOf(configuration) !== resourceKeyOf(next))
              readBackHistory.invalidateAssessment();
            setConfiguration(next);
          }}
        />
        <div>
          <DatabaseRolePanel
            choices={choices}
            onChange={(next) => {
              readBackHistory.invalidateAssessment();
              setSelectedRoles(next);
            }}
          />
          <ReadBackPanel
            configuration={configuration}
            history={readBackHistory}
            environmentReady={environmentReady}
            applying={progress.state === "applying"}
          />
        </div>
      </div>
    </div>
  );
};
