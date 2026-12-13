import { useState } from "react";
import type { Challenge } from "../domain/challenge.ts";
import { EMPTY_DESIGN, type Design } from "../domain/design.ts";
import { DesignCanvas } from "./design/DesignCanvas.tsx";
import { useAppliedDesign } from "./design/useAppliedDesign.ts";
import { EnvironmentNotice } from "./EnvironmentNotice.tsx";
import { ModeBadge } from "./ModeBadge.tsx";
import { RequirementPanel } from "./RequirementPanel.tsx";
import { RunPanel } from "./runs/RunPanel.tsx";
import { useExecutionEnvironment } from "./useExecutionEnvironment.ts";

type WorkbenchProps = { challenge: Challenge; onLeave: () => void };

export const Workbench = ({ challenge, onLeave }: WorkbenchProps) => {
  const environment = useExecutionEnvironment();
  const [design, setDesign] = useState<Design>(EMPTY_DESIGN);
  const application = useAppliedDesign(design, environment.state === "ready");

  return (
    <div className="workbench">
      <header className="topbar">
        <span className="wordmark">kumuzu</span>
        <ModeBadge />
        <button type="button" className="quiet" onClick={onLeave}>
          お題を選び直す
        </button>
      </header>
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns">
        <RequirementPanel challenge={challenge} />
        <DesignCanvas design={design} application={application} onChange={setDesign} />
        <RunPanel design={design} sampleInput={challenge.sampleInput} />
      </div>
    </div>
  );
};
