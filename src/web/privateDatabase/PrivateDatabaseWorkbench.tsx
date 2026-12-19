import { assessPrivateDatabase } from "../../domain/privateDatabase/assessment.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";
import { databaseObservationOf } from "./assessmentObservation.ts";
import {
  databaseRolesOf,
  retainDatabaseRoles,
  type DatabaseRoles,
} from "../../domain/privateDatabase/roles.ts";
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

const EMPTY_CONFIGURATION: PrivateDatabaseConfiguration = { elements: [], ...WITHOUT_CONNECTIONS };
const REQUIREMENT_NOTE =
  "達成したかどうかは、要件を決めた人が判断します。KUZUMU が示すのは、置いた構成と、エミュレーターから読み戻した各サーバーの所属と経路、その設定から判断した届くかどうかです。通信は流しません。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [configuration, setConfiguration] = useState(EMPTY_CONFIGURATION);
  const [followUp, setFollowUp] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<Partial<DatabaseRoles>>({});
  const roles = databaseRolesOf(configuration, selectedRoles);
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
            setSelectedRoles((previous) => retainDatabaseRoles(configuration, previous));
            if (resourceKeyOf(configuration) !== resourceKeyOf(next))
              readBackHistory.invalidateAssessment();
            setConfiguration(next);
          }}
        />
        <div>
          <DatabaseRolePanel
            configuration={configuration}
            roles={roles}
            onChange={setSelectedRoles}
          />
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
