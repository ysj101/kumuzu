import { RoleField } from "../RoleField.tsx";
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
import { orderChoices, type OrderRoles } from "../../domain/orders/roles.ts";

const REQUIREMENT_NOTE = "「注文する」を入力先につなぎます。実行記録から判定します。";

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
  const [targetId, setTargetId] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const changeTarget = (id: string | null) => {
    if (id === targetId) return;
    setTargetId(id);
    setStart(history.records.length);
    const next = orderChoices(design, id, selectedRoles, true);
    setSelectedRoles({ delivery: next.delivery.manual, audit: next.audit.manual });
  };
  const choices = orderChoices(design, targetId, selectedRoles, requirements.followUp);
  const roles = { delivery: choices.delivery.id, audit: choices.audit.id };
  const recent = history.records.slice(start);
  const records =
    recent.findLast((r) => r.kind === "input")?.target.nodeId === targetId ? recent : [];
  const [source, setSource] = useState<string | null>(null);
  const step = guided ? guideStep(design, records, application, source, targetId) : undefined;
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
              assessments={assessOrders(design, records, roles, requirements.followUp)}
            />
          </RequirementPanel>
        )}
        <DesignCanvas
          targetId={targetId}
          onTarget={changeTarget}
          step={step}
          connectingFrom={source}
          setConnectingFrom={setSource}
          design={design}
          application={application}
          onChange={(next) => {
            if (targetId && !next.nodes.some((n) => n.id === targetId)) changeTarget(null);
            const nextChoices = orderChoices(next, targetId, selectedRoles, true);
            setSelectedRoles({
              delivery: nextChoices.delivery.manual,
              audit: nextChoices.audit.manual,
            });
            setDesign(next);
          }}
        />
        <RunPanel
          step={step}
          targetId={targetId}
          history={history}
          design={design}
          sampleInput={requirements.challenge.sampleInput}
        >
          <section className="run-section" aria-label="判定対象">
            <RoleField
              label="配送"
              choice={choices.delivery}
              empty="注文の入力先から届くキューをつないでください。"
              onSelect={(delivery) => setSelectedRoles({ delivery })}
            />
            {requirements.followUp && (
              <RoleField
                label="監査"
                choice={choices.audit}
                empty={
                  roles.delivery
                    ? "別のキューを同じSNSにつないでください。"
                    : "先に配送先を決めてください。"
                }
                onSelect={(audit) => setSelectedRoles({ ...selectedRoles, audit })}
              />
            )}
          </section>
        </RunPanel>
      </div>
    </div>
  );
};
