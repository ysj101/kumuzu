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
  "ユーザーのリクエストはインターネットから Web へ、内部通信は Web から DB へつなぎます。「届くかを確かめる」で現在の構成の3組を確認してください。判定は読み戻した設定に基づき、実通信は未検証です。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [configuration, setConfiguration] = useState(EMPTY_CONFIGURATION);
  const [followUp, setFollowUp] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<Partial<DatabaseRoles>>({});
  const choices = databaseChoices(configuration, selectedRoles);
  const roles = { webId: choices.web.id, databaseId: choices.database.id };
  const environment = useExecutionEnvironment();
  const environmentReady = environment.state === "ready";
  const application = useAppliedConfiguration(configuration, environmentReady);
  const readBackHistory = useReadBackHistory();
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
        />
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
          <DatabaseRolePanel choices={choices} onChange={setSelectedRoles} />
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
          <ReadBackPanel
            configuration={configuration}
            history={readBackHistory}
            environmentReady={environmentReady}
            applying={applyProgressOf(application.applied, configuration).state === "applying"}
          />
        </div>
      </div>
    </div>
  );
};
