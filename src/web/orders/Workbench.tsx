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
import { useRunHistory } from "./runs/useRunHistory.ts";
import { guideStep } from "./guideProgress.ts";
import { OrderGuide } from "./OrderGuide.tsx";

const REQUIREMENT_NOTE =
  "達成したかどうかは、要件を決めた人が判断します。KUZUMU が示すのは、構成・流した入力・観察した結果です。";

type WorkbenchProps = Omit<RequirementPanelProps, "challenge" | "note"> & {
  challenge: Challenge;
  guided: boolean;
  onLeave: () => void;
};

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
          <RequirementPanel {...requirements} note={REQUIREMENT_NOTE} />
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
