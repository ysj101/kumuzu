import { execution } from "./execution.ts";
import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { evaluated, type Grading, type NextAction } from "../../domain/progress.ts";
import { RoleField } from "../RoleField.tsx";
import { assessOrders, type AuditPause } from "../../domain/orders/assessment.ts";

import { useLayoutEffect, useState } from "react";
import type { Challenge } from "../../domain/challenge.ts";
import { EMPTY_DESIGN } from "../../domain/orders/design.ts";
import { DesignCanvas } from "./design/DesignCanvas.tsx";
import { useAppliedDesign } from "./design/useAppliedDesign.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { RequirementPanel, type RequirementPanelProps } from "../RequirementPanel.tsx";
import { RunHistoryList } from "./runs/RunHistoryList.tsx";
import { RunPanel } from "./runs/RunPanel.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";

import "./runs/results.css";
import { useRunHistory } from "./runs/useRunHistory.ts";
import { deliveryStage } from "./guideProgress.ts";
import { OrderGuide, useOrderStore } from "./OrderGuide.tsx";
import { messaging, orderRoute, type Diagram, type Lesson } from "../../domain/orders/diagram.ts";
import { OrderBrief } from "./OrderBrief.tsx";
import { orderChoices, type OrderRoles } from "../../domain/orders/roles.ts";

const REQUIREMENT_NOTE = "「注文する」を入力先につなぎます。\nアプリが実行記録をもとに判定します。";

type WorkbenchProps = Omit<RequirementPanelProps, "challenge" | "note"> & {
  challenge: Challenge;
  lesson: Lesson;
  onLeave: () => void;
};

export const Workbench = ({ onLeave, lesson, ...requirements }: WorkbenchProps) => {
  const guided = lesson !== 0;
  useLayoutEffect(() => {
    if (guided) document.querySelector(".orders-workbench .workbench-columns")?.scrollTo(0, 0);
  }, [lesson, guided, requirements.followUp]);
  const environment = useExecutionEnvironment();
  const [diagram, setDiagram] = useState<Diagram>(EMPTY_DESIGN);
  const design = messaging(diagram);
  const [requestId, setRequestId] = useState<string | null>(null);
  const route = orderRoute(diagram, requestId);
  const store = useOrderStore(route.server, route.database);
  const targetId = guided ? (store.latest ? (route.recipient?.id ?? null) : null) : requestId;
  const [direct, setDirect] = useState(false);
  const application = useAppliedDesign(design, environment.state === "ready");

  const history = useRunHistory();
  const [selectedRoles, setSelectedRoles] = useState<Partial<OrderRoles>>({});

  const [start, setStart] = useState(0);
  const [assignedAudit, setAssignedAudit] = useState<string | null>(null);
  const [pauses, setPauses] = useState<AuditPause[]>([]);
  const invalidateRuns = () => {
    setAssignedAudit(null);
    setPauses([]);
    setStart(history.records.length);
    setSelectedRoles({});
  };
  const changeTarget = (id: string | null) => {
    setRequestId(id);
    store.clearResult();
    setDirect(false);
    invalidateRuns();
  };
  const choices = orderChoices(design, targetId, selectedRoles, requirements.followUp);
  const roles = { delivery: choices.delivery.id, audit: choices.audit.id };
  const recent = history.records.slice(start);
  const lastInput = recent.findLast((r) => r.kind === "input");
  const records =
    lastInput?.target.nodeId === targetId &&
    (!guided || lastInput.payload === JSON.stringify({ orderId: store.latest?.orderId }))
      ? recent
      : [];
  const last = pauses.at(-1);
  const paused = last?.end === null;
  // 担当の変更は再開として記録しない。入門では新しい監査先が決まった時点から停止する。
  const auditLesson = lesson === 3;
  if (assignedAudit !== roles.audit) {
    setAssignedAudit(roles.audit);
    const closed = paused ? pauses.slice(0, -1) : pauses;
    setPauses(
      auditLesson && roles.audit
        ? [...closed, { queueId: roles.audit, start: recent.length, end: null }]
        : closed,
    );
  }
  const toggleAudit = () => {
    if (history.busy || !roles.audit) return;
    setPauses(
      paused
        ? [...pauses.slice(0, -1), { ...last, end: recent.length }]
        : [...pauses, { queueId: roles.audit, start: recent.length, end: null }],
    );
  };
  const automatic = requirements.challenge.slug === "orders";
  const assessments =
    lesson === 1
      ? [store.assessment]
      : automatic
        ? assessOrders(design, records, roles, requirements.followUp, pauses)
        : [];
  const [source, setSource] = useState<string | null>(null);
  const queueOnly = lesson === 2;
  const [resumedId, setResumedId] = useState<string | null>(null);
  const input = records.findLast((r) => r.kind === "input");
  const stage = deliveryStage(input, resumedId);
  const deliveryStopped = queueOnly && stage !== "resumed";
  if (deliveryStopped && assessments[0]?.status === "achieved") {
    assessments[0] = {
      ...assessments[0],
      status: "unobserved",
      reason: "配送担当が不在の間にキューに直接送り、受信を再開してから調べてください。",
    };
  }
  const complete = assessments.length > 0 && assessments.every((a) => a.status === "achieved");
  const nextAction = (): NextAction | null => {
    if (lesson === 1)
      return store.done
        ? null
        : {
            text: store.next,
            targetId: route.database ? "challenge-controls" : "challenge-design",
          };
    if (guided && !store.latest)
      return {
        text: store.next,
        targetId: route.database ? "challenge-controls" : "challenge-design",
      };
    if (guided && !route.recipient)
      return {
        text: "Webサーバーから配送依頼を送る経路を作りましょう。",
        targetId: "challenge-design",
      };
    if (queueOnly && design.nodes.some((n) => n.id === targetId && n.kind === "snsTopic"))
      return {
        text: "第2問では、入力先をキューに変更して新しい注文を直接送ってください。",
        targetId: "challenge-design",
      };
    if (queueOnly && stage === "stored")
      return {
        text: "SQSが注文を受け付けました。配送担当の受信を再開してください。",
        targetId: "challenge-controls",
      };
    if (queueOnly && stage === "resumed" && !complete && assessments[0]?.status === "unobserved")
      return {
        text: "「受信して調べる」で注文IDを確認してください。",
        targetId: "observe-heading",
      };
    if (
      guided &&
      requirements.followUp &&
      design.nodes.some((n) => n.id === targetId && n.kind === "sqsQueue")
    )
      return {
        text: "今の入力先は1つのキューです。1回で複数の宛先に知らせるには、入力先をどう変えますか？",
        targetId: "challenge-design",
      };
    if (choices.delivery.candidates.length > 1 && !roles.delivery)
      return {
        text: "配送先が未選択です。「配送」でキューを選ぶと、受信済みの注文も判定します。",
        targetId: "order-roles",
      };
    if (!roles.delivery)
      return {
        text: "構成図で「注文する」から配送キューまでの経路をつないでください。",
        targetId: "challenge-design",
      };
    if (requirements.followUp && !roles.audit)
      return {
        text: "監査用のキューを同じSNSにつなぎ、候補が複数あれば「監査」で選んでください。",
        targetId: choices.audit.candidates.length ? "order-roles" : "challenge-design",
      };
    const remaining = assessments.find((a) => a.status !== "achieved");
    if (!remaining) return null;
    if (auditLesson && paused && (!input || (last && last.start > recent.lastIndexOf(input))))
      return {
        text: "監査の受信は停止中です。注文を発行し、配送キューで受信してください。",
        targetId: "input-heading",
      };
    if (requirements.followUp && !paused && !pauses.length)
      return {
        text: "「監査の受信を停止」を押してから、SNSに注文を発行してください。",
        targetId: "order-roles",
      };
    return remaining.nextAction
      ? { text: remaining.nextAction.split("\n")[0] ?? remaining.nextAction }
      : null;
  };
  const key = JSON.stringify([targetId, roles, requirements.followUp]);
  const grading: Grading = automatic
    ? {
        grading: "automatic",
        scope: requirements.followUp ? "extra" : "basic",
        celebrate: "requirements",
        progress: history.requestError
          ? {
              state: "idle",
              next: {
                text: "実行結果を確認できませんでした。接続を確認して同じ操作をやり直してください。",
              },
            }
          : history.busy
            ? { state: "pending", attemptId: key, message: "注文の実行記録を確認しています。" }
            : evaluated(
                {
                  attemptId:
                    lesson === 1
                      ? (store.latest?.orderId ?? "start")
                      : (input?.id ?? "before-input"),
                  evaluatedFor: key,
                  requirements: assessments,
                },
                nextAction(),
              ),
      }
    : { grading: "manual" };
  return (
    <div className="workbench orders-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />

      <ChallengeWorkbench
        busy={history.busy}
        {...grading}
        environment={environment.state}
        runClass="design-runs"
        history={history.records.length > 0 && <RunHistoryList records={history.records} />}

        brief={
          lesson === 1 ? (
            <OrderGuide />
          ) : guided ? (
            <OrderBrief audit={requirements.followUp} />
          ) : (
            <RequirementPanel
              {...requirements}
              note={automatic ? REQUIREMENT_NOTE : "実行記録と要件を照らし合わせてください。"}
            />
          )
        }
        design={
          <DesignCanvas
            targetId={requestId}
            onTarget={changeTarget}
            lesson={lesson}
            connectingFrom={source}
            setConnectingFrom={setSource}
            design={diagram}
            application={application}
            onChange={(next) => {
              const updated = orderRoute(next, requestId);
              if (!next.nodes.length) {
                store.reset();
                setDirect(false);
              }
              if (requestId && !next.nodes.some((n) => n.id === requestId)) changeTarget(null);
              else if (
                guided &&
                (updated.database?.id !== route.database?.id ||
                  updated.recipient?.id !== route.recipient?.id)
              ) {
                invalidateRuns();
                if (updated.database?.id !== route.database?.id) {
                  store.clearResult();
                  setDirect(false);
                }
              } else {
                // 受信で実証済みの配送先は、監査用の購読を増やしても引き継ぐ。
                const retained =
                  assessments[0]?.status === "achieved"
                    ? { ...selectedRoles, delivery: roles.delivery }
                    : selectedRoles;
                const nextChoices = orderChoices(messaging(next), targetId, retained, true);
                setSelectedRoles({
                  delivery: nextChoices.delivery.manual,
                  audit: nextChoices.audit.manual,
                });
              }
              setDiagram(next);
            }}
          />
        }
        controls={
          lesson === 1 ? (
            <>
              {store.controls}
              {store.done && (
                <section className="run-section">
                  <p>保存した注文を読み出せました。次はこの構成に配送の仕組みを加えましょう。</p>
                  <button
                    className="primary"
                    onClick={() => {
                      setSource(null);
                      requirements.onChangeStep(false);
                    }}
                  >
                    第2問へ進む →
                  </button>
                </section>
              )}
            </>
          ) : (
            <>
              {guided && !store.latest && store.controls}
              {queueOnly && (
                <section className="run-section">
                  {store.latest && deliveryStopped && (
                    <>
                      <button
                        className="quiet"
                        onClick={() => {
                          const result = execution.simulate("配送の直接依頼", (service) =>
                            service("配送担当", "依頼の受付", () => ({
                              ok: false,
                              reason: "unanswered",
                            })),
                          );
                          setDirect(!result.ok);
                        }}
                      >
                        配送担当に直接知らせる
                      </button>
                      {direct && (
                        <p role="status">
                          配送担当が応答しません。注文はDBに残っていますが、直接送った依頼は届きませんでした。
                        </p>
                      )}
                    </>
                  )}
                  {deliveryStopped ? (
                    <>
                      <p role="status">配送担当は不在です。注文を送っても、まだ受信しません。</p>
                      {stage === "stored" && (
                        <button
                          type="button"
                          className="primary"
                          disabled={history.busy}
                          onClick={() => setResumedId(input?.id ?? null)}
                        >
                          配送の受信を再開
                        </button>
                      )}
                    </>
                  ) : (
                    <p role="status">
                      配送担当が戻りました。後から注文を取り出せるか確かめましょう。
                    </p>
                  )}
                </section>
              )}
              {guided && complete && !history.busy && !history.requestError && (
                <section className="run-section">
                  {queueOnly ? (
                    <>
                      <p>不在中に預けた注文を、配送担当が後から受け取れました。</p>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          setSource(null);
                          requirements.onChangeStep(true);
                        }}
                      >
                        第3問へ進む →
                      </button>
                    </>
                  ) : (
                    <>
                      <h2>注文入門をクリア！</h2>
                      <p>
                        SNSが同じ注文を両方に配り、それぞれのSQSキューで、担当者が受け取るまで保管できました。
                      </p>
                      <button className="quiet" onClick={onLeave}>
                        トップへ戻る
                      </button>
                    </>
                  )}
                </section>
              )}
              <RunPanel
                auditLesson={
                  auditLesson
                    ? { ...roles, toggleAudit, orderId: store.latest?.orderId }
                    : undefined
                }
                guided={guided}
                deliveryStopped={deliveryStopped}
                targetId={targetId}
                history={history}
                pausedQueueId={paused ? roles.audit : null}
                design={design}
                sampleInput={
                  guided && store.latest
                    ? JSON.stringify({ orderId: store.latest.orderId })
                    : requirements.challenge.sampleInput
                }
              >
                {automatic && (
                  <section
                    id="order-roles"
                    tabIndex={-1}
                    className="run-section"
                    aria-label="判定対象"
                  >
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
                    {!auditLesson && roles.audit && (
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
                )}
              </RunPanel>
            </>
          )
        }
      />
    </div>
  );
};
