import { useRef, useState } from "react";
import { reservationChallenge as challenge } from "../../domain/reservation/challenge.ts";
import { assessReservation, assessNotifications } from "../../domain/reservation/assessment.ts";
import {
  actions,
  choices,
  missing,
  paymentGap,
  initial,
  type Action,
  type Diagram,
  type Trial,
  type Buyer,
} from "../../domain/reservation/model.ts";
import { evaluated, type Progress } from "../../domain/progress.ts";
import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { PreviousResult } from "../AssessmentPanel.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { RequirementPanel } from "../RequirementPanel.tsx";
import { original, type Placement } from "./canvas.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { Design } from "./Design.tsx";
import { RunDetails, RunError } from "../Execution.tsx";
import { compareTrials } from "../../domain/reservation/comparison.ts";
import { RecordBook, SaleState, actionLabel } from "./RecordBook.tsx";
import { sample, requestStep, deadlineSteps, identitySteps } from "./execution.ts";
import "./reservation.css";

const basic: Action[] = ["race", "pay"];
const extended: Action[] = ["race", "resend", "expire", "next", "pay", "late"];
type Checks = ReturnType<typeof assessNotifications>;
type Saved = {
  checks: Checks;
  layout: Placement;
  run: Trial;
  memo: string;
  extra: boolean;
  draw: boolean;
};
export function ReservationWorkbench({ onLeave }: { onLeave: () => void }) {
  const environment = useExecutionEnvironment();
  const [restored, setRestored] = useState(0);
  const [layout, setLayout] = useState(original);
  const [design, setDesign] = useState(initial);
  const [memo, setMemo] = useState("");
  const [extra, setExtra] = useState(false);
  const [first, setFirst] = useState<Buyer>("A");
  const [draw, setDraw] = useState(false);
  const [run, setRun] = useState<Trial | null>(null);
  const [past, setPast] = useState<Saved[]>([]);
  const [processing, setProcessing] = useState<Action | null>(null);
  const [checks, setChecks] = useState<Checks>(() => assessNotifications());
  const [samples, setSamples] = useState<Trial[]>([]);
  const [comparing, setComparing] = useState(false);
  const [comparisonFailed, setComparisonFailed] = useState(false);
  const busy = processing !== null || comparing;
  const [failed, setFailed] = useState<Action | null>(null);
  const lock = useRef(false);
  const id = useRef(crypto.randomUUID());
  const gap = missing(design);
  const routeGap = paymentGap(design);
  function archive() {
    if (run) setPast((old) => [{ checks, run, memo, extra, draw, layout }, ...old]);
    setChecks(assessNotifications());
    setSamples([]);
    setComparisonFailed(false);
    id.current = crypto.randomUUID();
    setFailed(null);
    setRun(null);
  }
  function edit(d: Diagram, nextLayout: Placement) {
    if (lock.current) return;
    archive();
    setLayout(nextLayout);
    setDesign(d);
  }
  async function execute(list: Action[], restart = false) {
    if (lock.current || gap || environment.state !== "ready") return;
    lock.current = true;
    if (restart) archive();
    let current = restart ? null : run;
    try {
      for (const action of list) {
        if (!choices(current?.history ?? [], design).includes(action)) break;
        try {
          setProcessing(action);
          if (action === "late") {
            const boundary = await sample(design, first, deadlineSteps);
            const early = await sample(design, first, identitySteps);
            setChecks(assessNotifications(boundary, early));
          }
          const updated: Trial = await requestStep(
            id.current,
            design,
            first,
            action,
            current?.history.length ?? 0,
          );
          current = updated;
          setRun(updated);
          setFailed(null);
        } catch {
          setFailed(action);
          break;
        }
      }
    } finally {
      setProcessing(null);
      lock.current = false;
    }
  }
  async function compare() {
    if (lock.current) return;
    lock.current = true;
    setComparing(true);
    setComparisonFailed(false);
    try {
      const trials: Trial[] = [];
      for (const enabled of [false, true]) {
        trials.push(await sample({ ...design, version: enabled }, first, ["race"]));
        if (extra) {
          trials.push(
            await sample(
              { ...design, version: true, deadline: true, identity: enabled },
              first,
              identitySteps,
            ),
          );
          trials.push(
            await sample(
              { ...design, version: true, identity: true, deadline: enabled },
              first,
              deadlineSteps,
            ),
          );
        }
      }
      setSamples(trials);
    } catch {
      setComparisonFailed(true);
    } finally {
      setComparing(false);
      lock.current = false;
    }
  }
  const comparisons = compareTrials(samples, extra);
  const requirements = run ? [...assessReservation(run, extra), ...(extra ? checks : [])] : [];
  const pending = requirements.find((a) => a.status !== "achieved");
  const next = failed ? "同じ操作を再試行してください。" : pending?.nextAction;
  const progress: Progress =
    processing !== null
      ? {
          state: "pending",
          attemptId: id.current,
          message: actions[processing] + "：DynamoDBの記録を確認しています。",
        }
      : run
        ? evaluated(
            { attemptId: run.id, evaluatedFor: run.id, requirements },
            next
              ? {
                  text: next,
                  ...(!failed && routeGap && pending?.id === "purchase"
                    ? { targetId: "challenge-design" }
                    : {}),
                }
              : null,
          )
        : {
            state: "idle",
            next: {
              text:
                gap ||
                (failed
                  ? "記録を確認できませんでした。同じ操作をもう一度試してください。"
                  : routeGap || "2人の申込を試してください。"),
              targetId: gap || routeGap ? "challenge-design" : "challenge-controls",
            },
          };
  const available = choices(run?.history ?? [], design).filter((a) => extra || basic.includes(a));
  return (
    <main className="workbench reservation-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <ChallengeWorkbench
        busy={busy}
        grading="automatic"

        environment={environment.state}
        scope={extra ? "extra" : "basic"}
        celebrate="requirements"
        progress={progress}
        runClass="sale-record"
        brief={
          <RequirementPanel
            challenge={challenge}
            extraConditions={challenge.extra}
            followUp={extra}
            onChangeStep={setExtra}
            disabled={busy}
            note="申込者から予約受付と決済サービスへ、それぞれ矢印を引いてください。予約できた人が決済を始めると、決済サービスが決済通知のLambdaに結果を送ります。Lambda、決済、時刻は模擬し、DynamoDBはAWS Emulatorで動かします。"
          />
        }
        design={
          <Design
            key={restored}
            value={design}
            extra={extra}
            layout={layout}
            busy={busy}
            onChange={edit}
            onLayout={setLayout}
          />
        }
        controls={
          <section className="run-section">
            <h2>実験の条件</h2>
            <label className="field">
              書き込み順
              <select
                value={draw ? "draw" : "first"}
                disabled={busy}
                onChange={(e) => {
                  archive();
                  const random = e.target.value === "draw";
                  setDraw(random);
                  setFirst(random && Math.random() < 0.5 ? "B" : "A");
                }}
              >
                <option value="first">先着順</option>
                <option value="draw">抽選</option>
              </select>
            </label>
            <p>{first}から書き込みます。2人とも更新前の在庫を読みます。</p>
            {draw && (
              <button
                className="quiet"
                disabled={busy}
                onClick={() => {
                  archive();
                  setFirst(Math.random() < 0.5 ? "B" : "A");
                }}
              >
                抽選し直す
              </button>
            )}
            {failed && (
              <RunError>記録を確認できませんでした。下の操作をもう一度試してください。</RunError>
            )}
            {!gap && routeGap && <p className="hint">まとめて試すと、申込の直後で止まります。</p>}
            {run && <p className="hint">まとめて試すと、確定済み99個からやり直します。</p>}
            <fieldset
              className="sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              <button
                className="primary"
                onClick={() => execute(routeGap ? ["race"] : extra ? extended : basic, true)}
              >
                {extra ? "追加実験をまとめて試す" : "基本実験をまとめて試す"}
              </button>
              {run && (
                <button className="quiet" onClick={archive}>
                  記録を残して再挑戦
                </button>
              )}
            </fieldset>
            {run && <SaleState trial={run} />}
            {extra && (
              <p className="hint">
                30秒の通知を試すと、同じ構成で15秒と18秒の通知も別々に検証します。
              </p>
            )}
            {(failed || available.length > 0) && (
              <>
                <h2>操作を選んで実験を進める</h2>
                <p className="hint">
                  {run
                    ? "今の状態から次の操作を1つ選びます。時刻は実験開始からの秒数です。"
                    : "申込の直後で止めて、2人への応答を確認できます。"}
                </p>
              </>
            )}
            <fieldset
              className="sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              {(failed ? [failed] : available).map((a) => (
                <button className="quiet" key={a} onClick={() => execute([a])}>
                  {failed ? "再試行 " : ""}
                  {actionLabel(a, run)}
                </button>
              ))}
            </fieldset>
            {!busy && run && !available.length && <p>構成を変えるか、同じ条件で再挑戦できます。</p>}
            {run && (
              <RunDetails title="条件を変えて比べる（任意）" className="sale-comparison">
                <p>
                  同じ申込順で、照合条件を一つずつ変えます。比較しても今の構成と判定は変わりません。
                </p>
                <button
                  className="quiet"
                  disabled={busy || environment.state !== "ready"}
                  onClick={compare}
                >
                  {comparing ? "比較中…" : "別の構成で比較する"}
                </button>
                {comparisonFailed && (
                  <RunError>比較結果を取得できませんでした。もう一度比較してください。</RunError>
                )}
                {comparisons.map((c) => (
                  <p key={c.id}>
                    <strong>
                      {c.status === "achieved" ? "比較済み" : "未比較"} {c.title}
                    </strong>
                    <br />
                    {c.status === "achieved"
                      ? c.reason
                      : samples.length &&
                          (c.id === "version" || samples.some((t) => t.history.length > 1))
                        ? "結果を比較できません。接続先を確認してください。"
                        : null}
                  </p>
                ))}
              </RunDetails>
            )}
          </section>
        }
        observations={
          run && (
            <section className="run-section">
              <RecordBook trial={run} names={layout.names} />
            </section>
          )
        }
        history={
          <section className="run-section">
            <RunDetails title="設計メモ（任意）">
              <textarea
                aria-label="設計メモ"
                value={memo}
                disabled={busy}
                onChange={(e) => setMemo(e.target.value)}
              />
            </RunDetails>
            {!!past.length && (
              <RunDetails title="以前の設計と比べる">
                {past.map((saved) => (
                  <section className="sale-past" key={saved.run.id}>
                    <p className="sale-note">{saved.memo}</p>
                    <PreviousResult
                      result={{
                        requirements: [
                          ...assessReservation(saved.run, saved.extra),
                          ...(saved.extra ? saved.checks : []),
                        ],
                      }}
                    />
                    <SaleState trial={saved.run} />
                    <RunDetails title="申込と決済の記録">
                      <RecordBook trial={saved.run} names={saved.layout.names} />
                    </RunDetails>
                    <button
                      className="quiet"
                      disabled={busy}
                      onClick={() => {
                        edit(saved.run.design, saved.layout);
                        setRestored((n) => n + 1);
                        setMemo(saved.memo);
                        setFirst(saved.run.first);
                        setExtra(saved.extra);
                        setDraw(saved.draw);
                      }}
                    >
                      この構成に戻す
                    </button>
                  </section>
                ))}
              </RunDetails>
            )}
          </section>
        }
      />
    </main>
  );
}
