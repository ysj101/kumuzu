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
import { Brand } from "../Workshop.tsx";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { Design } from "./Design.tsx";
import { RecordBook } from "./RecordBook.tsx";
import { execution } from "./execution.ts";
import "./reservation.css";

const basic: Action[] = ["race", "pay"];
const extended: Action[] = ["race", "resend", "expire", "next", "pay", "late"];
type Saved = { run: Trial; memo: string; extra: boolean; draw: boolean };
export function ReservationWorkbench({ onLeave }: { onLeave: () => void }) {
  const environment = useExecutionEnvironment();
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
    if (run) setPast((old) => [{ run, memo, extra, draw }, ...old]);
    id.current = crypto.randomUUID();
    setFailed(null);
    setRun(null);
  }
  function edit(d: Diagram) {
    if (lock.current) return;
    archive();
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
    <main className="reservation">
      <header>
        <Brand onHome={onLeave} />
        <button onClick={onLeave}>お題を選び直す</button>
      </header>
      <h1>{challenge.title}</h1>
      <p>{challenge.goal}</p>
      <ul>
        {challenge.constraints.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <button disabled={busy} onClick={() => setExtra(!extra)}>
        {extra ? "基本要件に戻る" : "追加要件を開く"}
      </button>
      {extra && (
        <aside>
          {challenge.followUp}
          <ul>
            {challenge.extra.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </aside>
      )}
      <EnvironmentNotice environment={environment} />
      <ChallengeWorkbench
        grading="automatic"
        layout="pair"
        environment={environment.state}
        scope={extra ? "extra" : "basic"}
        celebrate="requirements"
        progress={progress}
        runClass="sale-record"
        brief={null}
        design={
          <section id="challenge-design" tabIndex={-1}>
            <Design value={design} busy={busy} onChange={edit} />
            <label>
              設計メモ（任意）
              <textarea disabled={busy} value={memo} onChange={(e) => setMemo(e.target.value)} />
            </label>
            <small>
              Lambdaと決済、時刻の進行はアプリで再現します。DynamoDBの読み書きにはAWS
              Emulatorを使います。
            </small>
          </section>
        }
        controls={
          <>
            <h2>実験の条件</h2>
            <label>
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
              className="lab-parts sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              <button className="primary" onClick={() => execute(extra ? extended : basic, true)}>
                {extra ? "追加実験をまとめて試す" : "基本実験をまとめて試す"}
              </button>
              {run && <button onClick={archive}>記録を残して再挑戦</button>}
            </fieldset>
            <h2>1件ずつ試す</h2>
            <fieldset
              className="lab-parts sale-buttons"
              disabled={!!gap || busy || environment.state !== "ready"}
            >
              {(failed ? [failed] : available).map((a) => (
                <button key={a} onClick={() => execute([a])}>
                  {actions[a]}
                </button>
              ))}
            </fieldset>
            {!busy && run && !available.length && <p>構成を変えるか、同じ条件で再挑戦できます。</p>}
          </>
        }
        observations={run && <RecordBook trial={run} />}
      />
      {!!past.length && (
        <section>
          <h2>以前の設計と比べる</h2>
          <div className="sale-grid">
            {past.map((saved) => (
              <section key={saved.run.id}>
                <p className="sale-note">{saved.memo}</p>
                <PreviousResult
                  result={{ requirements: assessReservation(saved.run, saved.extra) }}
                />
                <RecordBook trial={saved.run} />
                <button
                  disabled={busy}
                  onClick={() => {
                    edit(saved.run.design);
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
          </div>
        </section>
      )}
    </main>
  );
}
