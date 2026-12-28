import { useRef, useState } from "react";
import { reservationChallenge as challenge } from "../../domain/reservation/challenge.ts";
import { assessReservation } from "../../domain/reservation/assessment.ts";
import {
  apiPath,
  actions,
  choices,
  missing,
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
import { RecordBook } from "./RecordBook.tsx";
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
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Action | null>(null);
  const lock = useRef(false);
  const id = useRef(crypto.randomUUID());
  const gap = missing(design);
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
    setBusy(true);
    if (restart) archive();
    let current = restart ? null : run;
    try {
      for (const action of list) {
        if (!choices(current?.history ?? []).includes(action)) break;
        try {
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
      setBusy(false);
      lock.current = false;
    }
  }
  const requirements = run ? assessReservation(run, extra) : [];
  const next = failed
    ? "同じ操作を再試行してください。"
    : requirements.find((a) => a.status !== "achieved")?.nextAction;
  const progress: Progress = busy
    ? { state: "pending", attemptId: id.current, message: "DynamoDBの記録を確認しています。" }
    : run
      ? evaluated(
          { attemptId: run.id, evaluatedFor: run.id, requirements },
          next ? { text: next } : null,
        )
      : {
          state: "idle",
          next: {
            text: gap || "2人の申込を試してください。",
            targetId: gap ? "challenge-design" : "challenge-controls",
          },
        };
  const available = choices(run?.history ?? []).filter((a) => extra || basic.includes(a));
  return (
    <main className="workbench reservation-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <ChallengeWorkbench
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
            note="Lambdaと決済、時刻の進行はアプリで再現します。DynamoDBの読み書きにはAWS Emulatorを使います。"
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
              <p role="alert">記録を確認できませんでした。同じ操作をもう一度試してください。</p>
            )}
            <fieldset
              className="sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              <button className="primary" onClick={() => execute(extra ? extended : basic, true)}>
                {extra ? "追加実験をまとめて試す" : "基本実験をまとめて試す"}
              </button>
              {run && (
                <button className="quiet" onClick={archive}>
                  記録を残して再挑戦
                </button>
              )}
            </fieldset>
            <h2>1件ずつ試す</h2>
            <fieldset
              className="sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              {(failed ? [failed] : available).map((a) => (
                <button className="quiet" key={a} onClick={() => execute([a])}>
                  {actions[a]}
                </button>
              ))}
            </fieldset>
            {!busy && run && !available.length && <p>構成を変えるか、同じ条件で再挑戦できます。</p>}
            <label className="field">
              設計メモ（任意）
              <textarea value={memo} disabled={busy} onChange={(e) => setMemo(e.target.value)} />
            </label>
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
          !!past.length && (
            <section className="run-section">
              <h2>以前の設計と比べる</h2>
              {past.map((saved) => (
                <section className="sale-past" key={saved.run.id}>
                  <p className="sale-note">{saved.memo}</p>
                  <PreviousResult
                    result={{ requirements: assessReservation(saved.run, saved.extra) }}
                  />
                  <RecordBook trial={saved.run} names={saved.layout.names} />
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
            </section>
          )
        }
      />
    </main>
  );
}
