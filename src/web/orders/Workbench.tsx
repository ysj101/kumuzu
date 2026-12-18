import { useState } from "react";
import { EMPTY_DESIGN, type Design } from "../../domain/orders/design.ts";
import { DesignCanvas } from "./design/DesignCanvas.tsx";
import { useAppliedDesign } from "./design/useAppliedDesign.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { RequirementPanel, type RequirementPanelProps } from "./RequirementPanel.tsx";
import { RunPanel } from "./runs/RunPanel.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";

import "./runs/results.css";
import { useRunHistory } from "./runs/useRunHistory.ts";
import { guideStep } from "./guideProgress.ts";
import { OrderGuide } from "./OrderGuide.tsx";

type WorkbenchProps = RequirementPanelProps & { guided: boolean; onLeave: () => void };

export const Workbench = ({ onLeave, guided, ...requirements }: WorkbenchProps) => {
  const environment = useExecutionEnvironment();
  const [design, setDesign] = useState<Design>(EMPTY_DESIGN);
  const application = useAppliedDesign(design, environment.state === "ready");

  const history = useRunHistory();
  const [source, setSource] = useState<string | null>(null);
  const step = guided ? guideStep(design, history.records, application, source) : undefined;
  return (
    <div className="workbench orders-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <div className="workbench-columns" data-guide={step}>
        {step ? (
          <OrderGuide step={step} onChangeStep={requirements.onChangeStep} />
        ) : (
          <RequirementPanel {...requirements} />
        )}
        <DesignCanvas
          step={step}
          connectingFrom={source}
          setConnectingFrom={setSource}
          design={design}
          application={application}
          onChange={setDesign}
        />
        <RunPanel
          step={step}
          history={history}
          design={design}
          sampleInput={requirements.challenge.sampleInput}
        />
      </div>
    </div>
  );
};
