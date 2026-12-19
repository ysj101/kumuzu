import { assessOrders } from "../../domain/orders/assessment.ts";
import { AssessmentPanel } from "../AssessmentPanel.tsx";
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
import { defaultOrderRoles, retainOrderRoles, type OrderRoles } from "../../domain/orders/roles.ts";

const REQUIREMENT_NOTE = "実行記録から判定します。";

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
  const [selectedRoles, setSelectedRoles] = useState<Partial<OrderRoles>>({});
  const roles = { ...defaultOrderRoles(design), ...selectedRoles };
  const queues = design.nodes.filter((node) => node.kind === "sqsQueue");
  const [source, setSource] = useState<string | null>(null);
  const step = guided ? guideStep(design, history.records, application, source, roles) : undefined;
  return (
    <div className="workbench orders-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />

      <div className="workbench-columns" data-guide={step}>
        {step ? (
          <OrderGuide step={step} onChangeStep={requirements.onChangeStep} />
        ) : (
          <RequirementPanel {...requirements} note={REQUIREMENT_NOTE}>
            <AssessmentPanel
              assessments={[
                ...assessOrders(design, history.records, roles),
                {
                  id: "orders-design",
                  title: "自由記述の設計メモ・実負荷",
                  status: "out-of-scope",
                  reason: "期待出力を定めない設計メモと実負荷は自動評価しません。",
                },
              ]}
            />
          </RequirementPanel>
        )}
        <DesignCanvas
          step={step}
          connectingFrom={source}
          setConnectingFrom={setSource}
          design={design}
          application={application}
          onChange={(next) => {
            setSelectedRoles((previous) => retainOrderRoles(design, previous));
            setDesign(next);
          }}
        />
        <RunPanel
          step={step}
          history={history}
          design={design}
          sampleInput={requirements.challenge.sampleInput}
        >
          <fieldset>
            <legend>判定対象の役割（名前ではなく要素 ID で区別）</legend>
            {(["delivery", "audit"] as const).map((role) => (
              <label key={role}>
                {role === "delivery" ? "配送" : "監査"}
                <select
                  value={roles[role] ?? ""}
                  onChange={(event) =>
                    setSelectedRoles((previous) => ({
                      ...previous,
                      [role]: event.target.value || null,
                    }))
                  }
                >
                  <option value="">未指定</option>
                  {roles[role] && !queues.some((queue) => queue.id === roles[role]) && (
                    <option value={roles[role]}>削除済み ({roles[role]})</option>
                  )}
                  {queues.map((queue) => (
                    <option key={queue.id} value={queue.id}>
                      {queue.label} ({queue.id})
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        </RunPanel>
      </div>
    </div>
  );
};
