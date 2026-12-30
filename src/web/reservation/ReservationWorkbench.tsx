import { useRef, useState } from "react";
import { reservationChallenge as challenge } from "../../domain/reservation/challenge.ts";
import { assessReservation } from "../../domain/reservation/assessment.ts";
import {
  apiPath,
  actions,
  choices,
  missing,
  paymentGap,
  initial,
  recordSchema,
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
import { execution } from "./execution.ts";
import "./reservation.css";

const basic: Action[] = ["race", "pay"];
const extended: Action[] = ["race", "resend", "expire", "next", "pay", "late"];
type Saved = { layout: Placement; run: Trial; memo: string; extra: boolean; draw: boolean };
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
  const busy = processing !== null;
  const [failed, setFailed] = useState<Action | null>(null);
  const lock = useRef(false);
  const id = useRef(crypto.randomUUID());
  const gap = missing(design);
  const routeGap = paymentGap(design);
  function archive() {
    if (run) setPast((old) => [{ run, memo, extra, draw, layout }, ...old]);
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
          const updated: Trial = await execution.request(
            actions[action],
            new URL(apiPath, window.location.origin).href,
            recordSchema,
            { id: id.current, version: current?.history.length ?? 0, design, first, action },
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
  const comparisons = compareTrials(
    [...(run ? [run] : []), ...past.map((item) => item.run)],
    extra,
  );
  const requirements = run ? [...assessReservation(run, extra), ...comparisons] : [];
  const pending = requirements.find((a) => a.status !== "achieved");
  const next = failed ? "同じ操作を再試行してください。" : pending?.nextAction;
  const progress: Progress = busy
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
              <RunDetails title="条件を変えて比べる" className="sale-comparison">
                {comparisons.map((c) => (
                  <p key={c.id}>
                    <strong>
                      {c.status === "achieved" ? "比較済み" : "未比較"} {c.title}
                    </strong>
                    <br />
                    {c.reason}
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
                      result={{ requirements: assessReservation(saved.run, saved.extra) }}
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
