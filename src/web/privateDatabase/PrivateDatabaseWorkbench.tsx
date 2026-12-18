import { useState } from "react";
import { privateDatabaseChallenge } from "../../domain/privateDatabase/challenge.ts";
import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import { RequirementPanel } from "../RequirementPanel.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { AreaCanvas } from "./AreaCanvas.tsx";
import "./privateDatabase.css";

const EMPTY_CONFIGURATION: PrivateDatabaseConfiguration = { elements: [] };
const REQUIREMENT_NOTE =
  "達成したかどうかは、要件を決めた人が判断します。KUZUMU が示すのは、置いた構成です。";

export const PrivateDatabaseWorkbench = ({ onLeave }: { onLeave: () => void }) => {
  const [configuration, setConfiguration] = useState(EMPTY_CONFIGURATION);
  const [followUp, setFollowUp] = useState(false);
  return (
    <div className="workbench private-database-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <div className="workbench-columns">
        <RequirementPanel
          challenge={privateDatabaseChallenge}
          followUp={followUp}
          onChangeStep={setFollowUp}
          note={REQUIREMENT_NOTE}
        />
        <AreaCanvas configuration={configuration} onChange={setConfiguration} />
      </div>
    </div>
  );
};
