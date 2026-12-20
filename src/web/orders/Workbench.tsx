import { Celebration } from "../Celebration.tsx";
import { RoleField } from "../RoleField.tsx";
import { assessOrders, type AuditPause } from "../../domain/orders/assessment.ts";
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

const REQUIREMENT_NOTE = "「注文する」を入力先につなぎます。\nアプリが実行記録をもとに判定します。";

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
  const [pauses, setPauses] = useState<AuditPause[]>([]);
  const changeTarget = (id: string | null) => {
    if (id === targetId) return;
    setTargetId(id);
    setPauses([]);
    setStart(history.records.length);
    const next = orderChoices(design, id, selectedRoles, true);
    setSelectedRoles({ delivery: next.delivery.manual, audit: next.audit.manual });
  };
  const choices = orderChoices(design, targetId, selectedRoles, requirements.followUp);
  const roles = { delivery: choices.delivery.id, audit: choices.audit.id };
  const recent = history.records.slice(start);
  const records =
    recent.findLast((r) => r.kind === "input")?.target.nodeId === targetId ? recent : [];
  const last = pauses.at(-1);
  const paused = last?.end === null;
  // 途中で役割を変えたり STEP 1 に戻ったりした場合は、停止を取り消す。明示的な再開とは区別する。
  if (paused && last.queueId !== roles.audit) setPauses(pauses.slice(0, -1));
  const toggleAudit = () => {
    if (history.busy || !roles.audit) return;
    setPauses(
      paused
        ? [...pauses.slice(0, -1), { ...last, end: recent.length }]
        : [...pauses, { queueId: roles.audit, start: recent.length, end: null }],
    );
  };
  const assessments = assessOrders(design, records, roles, requirements.followUp, pauses);
  const [source, setSource] = useState<string | null>(null);
  const [requirementsRead, setRequirementsRead] = useState(false);
  const step = !guided
    ? undefined
    : requirementsRead
      ? guideStep(design, records, application, source, targetId)
      : "requirements";
  return (
    <div className="workbench orders-workbench">
      <Celebration
        assessments={assessments}
        stage={requirements.followUp ? "extra" : "basic"}
        attempt={records.findLast((r) => r.kind === "input")?.id}
      />
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />

      <div className="workbench-columns" data-guide={step}>
        {step ? (
          <OrderGuide
            step={step}
            challenge={requirements.challenge}
            onRead={() => setRequirementsRead(true)}
            onChangeStep={requirements.onChangeStep}
          />
        ) : (
          <RequirementPanel {...requirements} note={REQUIREMENT_NOTE}>
            <AssessmentPanel assessments={assessments} />
            {choices.delivery.candidates.length > 1 && !roles.delivery && (
              <p role="status">
                配送先が未選択です。「配送」でキューを選ぶと、受信済みの注文も判定します。
              </p>
            )}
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
            // 受信で実証済みの配送先は、監査用の購読を増やしても引き継ぐ。
            const retained =
              assessments[0]?.status === "achieved"
                ? { ...selectedRoles, delivery: roles.delivery }
                : selectedRoles;
            const nextChoices = orderChoices(next, targetId, retained, true);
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
          pausedQueueId={paused ? roles.audit : null}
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
            {roles.audit && (
              <div className="audit-control">
                <button
                  type="button"
                  className="quiet"
                  disabled={history.busy}
                  onClick={toggleAudit}
                >
                  {paused ? "監査の受信を再開" : "監査の受信を停止"}
                </button>
                <p className="hint" role="status">
                  {paused
                    ? "監査の受信を停止中です。購読は続いています。注文を発行し、配送で受信してから再開してください。"
                    : "監査の受信を停止 → 注文を発行 → 配送で受信 → 監査を再開して受信の順で試してください。"}
                </p>
              </div>
            )}
          </section>
        </RunPanel>
      </div>
    </div>
  );
};
