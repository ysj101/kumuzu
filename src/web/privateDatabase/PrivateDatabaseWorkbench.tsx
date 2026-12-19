import { useState } from "react";
import { privateDatabaseChallenge } from "../../domain/privateDatabase/challenge.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { RequirementPanel } from "../RequirementPanel.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { AreaCanvas } from "./AreaCanvas.tsx";
import { useAppliedConfiguration } from "./useAppliedConfiguration.ts";
import "./privateDatabase.css";

const EMPTY_CONFIGURATION: PrivateDatabaseConfiguration = { elements: [] };
const REQUIREMENT_NOTE =
  "達成したかどうかは、要件を決めた人が判断します。KUZUMU が示すのは、置いた構成です。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [configuration, setConfiguration] = useState(EMPTY_CONFIGURATION);
  const [followUp, setFollowUp] = useState(false);
  const environment = useExecutionEnvironment();
  const application = useAppliedConfiguration(configuration, environment.state === "ready");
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
          onChange={setConfiguration}
        />
      </div>
    </div>
  );
};
