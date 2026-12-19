import { assessPrivateDatabase } from "../../domain/privateDatabase/assessment.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";
import { databaseObservationOf } from "./assessmentObservation.ts";
import { databaseChoices, type DatabaseRoles } from "../../domain/privateDatabase/roles.ts";
import { DatabaseRolePanel } from "./DatabaseRolePanel.tsx";
import { useState } from "react";
import { privateDatabaseChallenge } from "../../domain/privateDatabase/challenge.ts";
import {
  WITHOUT_CONNECTIONS,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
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

const EMPTY_CONFIGURATION: PrivateDatabaseConfiguration = {
  elements: [],
  ...WITHOUT_CONNECTIONS,
  internet: { position: { x: 16, y: 12 } },
};
const REQUIREMENT_NOTE =
  "インターネットから Web、Web から DB へ矢印でつなぎます。役割が決まると、読み戻した設定で3つの通信条件を自動確認します。実通信は流しません。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [configuration, setConfiguration] = useState(EMPTY_CONFIGURATION);
  const [followUp, setFollowUp] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<Partial<DatabaseRoles>>({});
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
  return (
    <div className="workbench private-database-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns">
        <RequirementPanel
          challenge={privateDatabaseChallenge}
          followUp={followUp}
          onChangeStep={setFollowUp}
          note={REQUIREMENT_NOTE}
        >
          <AssessmentPanel
            assessments={assessPrivateDatabase(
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
            )}
          />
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
