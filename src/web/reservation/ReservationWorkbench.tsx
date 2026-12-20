import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { evaluated, type Progress } from "../../domain/progress.ts";
import { ApplicationDiagram } from "./ApplicationDiagram.tsx";
import { useRef, useState } from "react";
import { assessReservation } from "../../domain/reservation/assessment.ts";
import { PreviousResult } from "../AssessmentPanel.tsx";
import {
  newReservationRun,
  retryReservationRun,
  finishReservationRun,
  withReservationLock,
  type ReservationRun as Run,
} from "./run.ts";
import { reservationChallenge as challenge } from "../../domain/reservation/challenge.ts";
import {
  actions,
  apiPath,
  buyers,
  initial,
  methods,
  options,
  saleSchema,
  stock,
  type Action,
  type Method,
} from "../../domain/reservation/sale.ts";
import { Brand } from "../Workshop.tsx";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { activeRuntime } from "../runtime/activeRuntime.ts";
import { requestThrough } from "../runtime/runnerRequest.ts";
import "./reservation.css";

function RecordBook({ run, archived = false }: { run: Run; archived?: boolean }) {
  const { history, method } = run.sale;
  const current = history.at(-1) ?? initial;
  const { confirmed, held, available } = stock(current);
  return (
    <>
      <h2>{methods[method]}</h2>
      <p>実行ID: {run.id}</p>
      <p className="sale-note">{run.design}</p>
      {archived && <PreviousResult result={{ requirements: run.assessments }} />}
      <p className="sale-flow">
        {method === "instant" ? "申込 → 到着順に確保" : "応募を保存 → 締切 → 抽選"} → DynamoDB
        で在庫を更新
      </p>
      <div>
        <p className="sale-count">
          確定 {confirmed} 確保中 {held} 残り {available}
        </p>
        <div className="sale-buyers">
          {buyers.map((b) => (
            <span key={b}>
              {b}-01 <strong>{current[b]}</strong>
            </span>
          ))}
        </div>
      </div>
      <table>
        <caption>操作ごとの在庫</caption>
        <thead>
          <tr>
            <th>操作と応答</th>
            <th>確定</th>
            <th>確保中</th>
            <th>残り</th>
          </tr>
        </thead>
        <tbody>
          {[...history].reverse().map((step, i) => {
            const counts = stock(step);
            return (
              <tr key={history.length - i}>
                <td>
                  {history.length - i}. {actions[step.action]}
                  <small>{step.note}</small>
                  <small>
                    A {step.A} ／ B {step.B}
                  </small>
                </td>
                <td>{counts.confirmed}</td>
                <td>{counts.held}</td>
                <td>{counts.available}</td>
              </tr>
            );
          })}
          <tr>
            <td>開始時</td>
            <td>99</td>
            <td>0</td>
            <td>1</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

export function ReservationWorkbench({ onLeave }: { onLeave: () => void }) {
  const environment = useExecutionEnvironment();
  const [draft, setDraft] = useState("");
  const [design, setDesign] = useState("");
  const [extended, setExtended] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [past, setPast] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Action | null>(null);
  const lock = useRef(false);
  const [method, setMethod] = useState<Method | null>(null);
  function connect(method: Method | null) {
    if (lock.current) return;
    if (run?.sale.history.length) setPast([finishReservationRun(run, extended), ...past]);
    setMethod(method);
    setFailed(null);
    setRun(method && design ? newReservationRun(design, method, extended) : null);
  }
  async function execute(action: Action) {
    if (!run) return;
    await withReservationLock(lock, async () => {
      setBusy(true);
      try {
        const sale = await requestThrough(
          activeRuntime().transport,
          new URL(apiPath, window.location.origin).href,
          saleSchema,
          { id: run.id, version: run.sale.history.length, method: run.sale.method, action },
        );
        setRun({ ...run, sale, assessments: assessReservation(sale, extended) });
        setFailed(null);
      } catch {
        setFailed(action);
      } finally {
        setBusy(false);
      }
    });
  }
  function retry() {
    if (!run || lock.current) return;
    const next = retryReservationRun(run, extended, past);
    setPast(next.past);
    setRun(next.run);
    setFailed(null);
  }
  function toggleExtended() {
    if (lock.current) return;
    setExtended(!extended);
    if (run) setRun({ ...run, assessments: assessReservation(run.sale, !extended) });
  }
  function compare() {
    if (lock.current) return;
    if (run?.sale.history.length) setPast([finishReservationRun(run, extended), ...past]);
    setRun(null);
    setMethod(null);
    setDesign("");
    setFailed(null);
  }
  const choices = run
    ? options(run.sale.history.at(-1) ?? initial)
        .filter((a) => !failed || a === failed)
        .filter((a) => extended || a === "apply" || a === "allocate" || a === "success")
    : [];
  const outstanding = run?.assessments.filter((a) => a.status !== "achieved");
  const next = failed
    ? "記録を確認できませんでした。同じ操作をもう一度試してください。"
    : (extended ? outstanding?.at(-1) : outstanding?.[0])?.nextAction?.split("\n")[0];
  const progress: Progress = run
    ? evaluated(
        {
          attemptId: run.id,
          evaluatedFor: JSON.stringify([run.id, run.sale.method, extended]),
          requirements: run.assessments,
        },
        next ? { text: next } : null,
      )
    : {
        state: "idle",
        next: {
          text: design
            ? "構成図で受付方法を選んでください。"
            : "販売の仕組みと理由を記入してください。",
          targetId: design ? "challenge-design" : "sale-design",
        },
      };
  return (
    <main className="reservation">
      <header>
        <Brand onHome={onLeave} />
        <button onClick={onLeave}>お題を選び直す</button>
      </header>
      <h1>{challenge.title}</h1>
      <EnvironmentNotice environment={environment} />
      <p className="requirement-goal">{challenge.goal}</p>
      <ChallengeWorkbench
        grading="automatic"
        layout="pair"
        environment={environment.state}
        scope={extended ? "extra" : "basic"}
        celebrate="requirements"
        progress={progress}
        runClass={run ? "sale-record" : "sale-intro"}
        runLabel={run ? methods[run.sale.method] + "の記録" : "実行と観察"}
        brief={null}
        design={
          <section className="sale-work" id="challenge-design" tabIndex={-1}>
            <ApplicationDiagram method={method} busy={busy} onChange={connect} />
            {!design ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setDesign(draft.trim());
                  if (method) setRun(newReservationRun(draft.trim(), method, extended));
                }}
              >
                <h2>
                  <label htmlFor="sale-design">どんな仕組みで販売しますか？</label>
                </h2>
                <p>
                  何を公平と考え、どこで購入者を決めますか。
                  <br />
                  考えた構成と、その理由を書いてください。
                </p>
                <textarea
                  id="sale-design"
                  rows={5}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="販売方法、処理の流れ、優先したこと"
                />
                <button className="primary" disabled={!draft.trim()}>
                  設計を記録して試す
                </button>
              </form>
            ) : (
              <>
                {!run && (
                  <>
                    <p className="sale-note">{design}</p>
                    <p>
                      構成図で受付につないでください。
                      <br />
                      記入した設計はあとで別の案と比べるためのメモです。
                    </p>
                  </>
                )}
                {extended ? (
                  <aside>
                    <h3>追加要件</h3>
                    <p className="requirement-goal">{challenge.followUp}</p>
                    <p>
                      実験では商品を確保してから15秒で在庫を戻します。
                      <br />
                      決済に失敗した場合と、期限が過ぎてから決済成功の通知が届いた場合を比べてください。
                    </p>
                    <p>
                      受付 → 割り当て → 再送 → 15秒経過 → 再割り当て → 決済成功 →
                      30秒後の通知の順で確認します。
                      <br />
                      通常の決済だけでは追加要件を達成できません。
                    </p>
                    <button disabled={busy} onClick={toggleExtended}>
                      基本要件に戻る
                    </button>
                  </aside>
                ) : (
                  <button disabled={busy} onClick={toggleExtended}>
                    追加要件を開く
                  </button>
                )}
                {run && (
                  <p>
                    <button disabled={busy} onClick={retry}>
                      記録を残して同じ方式で再挑戦
                    </button>
                  </p>
                )}
                <p>
                  <button disabled={busy} onClick={compare}>
                    {run?.sale.history.length ? "記録を残して別案を試す" : "設計に戻る"}
                  </button>
                </p>
              </>
            )}
          </section>
        }
        controls={
          <>
            {run && (
              <>
                <h2>最後の1個を試す</h2>
                <p>
                  {run.sale.method === "instant"
                    ? "到着順に処理します。確保の直前で止めて受付状態を観察できます。"
                    : "2人の応募を締め切ってから、同じ確率で1人を選びます。"}
                </p>
                <p className="hint">
                  在庫は実行環境の DynamoDB に記録します。決済と時間経過は教材内の模擬操作です。
                </p>
                {failed && (
                  <p role="alert">
                    記録を確認できませんでした。接続を確認して同じ操作を再試行してください。
                  </p>
                )}
                {choices.length === 0 && (
                  <p>実験が終わりました。記録を残して別案と比べられます。</p>
                )}
                <div className="sale-buttons">
                  {choices.map((a) => (
                    <button
                      key={a}
                      className={a === "resend" ? "" : "primary"}
                      disabled={busy || environment.state !== "ready"}
                      onClick={() => void execute(a)}
                    >
                      {actions[a]}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        }
        observations={
          run ? (
            <RecordBook run={run} />
          ) : (
            <>
              <h2>残り1個に、希望者は2人</h2>
              <div className="sale-stock" aria-hidden="true">
                {Array.from({ length: 100 }, (_, i) => (
                  <span key={i} />
                ))}
              </div>
              <p>99個は購入確定済み。A と B にそれぞれ、いつ何を伝えますか？</p>
            </>
          )
        }
      />
      {past.length > 0 && (
        <section>
          <h2>以前の設計と比べる</h2>
          <p>
            結果を待つ時間、公平性、運用コストのどれを優先しましたか？
            どんな条件なら別案を選びますか？
          </p>
          <div className="sale-grid">
            {past.map((r) => (
              <section
                key={r.id}
                className="sale-record"
                aria-label={methods[r.sale.method] + "の過去の記録"}
              >
                <RecordBook run={r} archived />
              </section>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
