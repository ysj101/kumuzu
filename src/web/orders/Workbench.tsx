import { useState } from "react";
import type { Challenge } from "../../domain/challenge.ts";
import { EMPTY_DESIGN, type Design } from "../../domain/orders/design.ts";
import { DesignCanvas } from "./design/DesignCanvas.tsx";
import { useAppliedDesign } from "./design/useAppliedDesign.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { RequirementPanel, type RequirementPanelProps } from "../RequirementPanel.tsx";
import { RunPanel } from "./runs/RunPanel.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";

import "./runs/results.css";

const REQUIREMENT_NOTE =
  "達成したかどうかは、要件を決めた人が判断します。KUZUMU が示すのは、構成・流した入力・観察した結果です。";

type WorkbenchProps = Omit<RequirementPanelProps, "challenge" | "note"> & {
  challenge: Challenge;
  onLeave: () => void;
};

export const Workbench = ({ onLeave, ...requirements }: WorkbenchProps) => {
  const environment = useExecutionEnvironment();
  const [design, setDesign] = useState<Design>(EMPTY_DESIGN);
  const application = useAppliedDesign(design, environment.state === "ready");

  return (
    <div className="workbench orders-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns">
        <RequirementPanel {...requirements} note={REQUIREMENT_NOTE} />
        <DesignCanvas design={design} application={application} onChange={setDesign} />
        <RunPanel design={design} sampleInput={requirements.challenge.sampleInput} />
      </div>
    </div>
  );
};
