import { useState } from "react";
import {
  initial,
  gap,
  names,
  report,
  assess,
  type Diagram,
  type RecordRow,
} from "../../domain/festival.ts";
import { evaluated, type Progress } from "../../domain/progress.ts";
import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { RequirementPanel } from "../RequirementPanel.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import { useExecutionEnvironment } from "../useExecutionEnvironment.ts";
import { challengeExecution } from "../runnerClient.ts";
import { RunDetails } from "../Execution.tsx";
import { Design, Settings } from "./Design.tsx";
import "./festival.css";

const challenge = {
  title: "会場マップは公開したまま、待ち時間のAPIを守ろう",
  goal: "イベント会場で、送信元 B から待ち時間の問い合わせが相次いでいます。避難経路を載せたマップは全員に公開したまま、B からの問い合わせを止めてください。",
  constraints: [
    "A と B が同じマップを開けること。",
    "A に更新前は10分、更新後は25分と表示すること。",
    "B がどの公開 URL から問い合わせても、関数の実行やデータの読み取りの前に拒否すること。",
  ],
  followUp: "2人がマップを開いたとき、S3 からの取得を1回に減らしてください。",
};
const execution = challengeExecution("festival");
type Run = { id: string; d: Diagram; rows: RecordRow[] };
function Results({ run }: { run: Run }) {
  const total = (key: "calls" | "reads" | "files") => run.rows.reduce((n, r) => n + r[key], 0);
  return (
    <section className="festival-results">
      <h2>アクセスの記録</h2>
      <p className="festival-count">
        Lambda {total("calls")}回 · 読み取り {total("reads")}回 · S3 {total("files")}回
      </p>
      {run.rows.map((r, i) => (
        <div className="festival-row" key={i}>
          {r.second === 5 && <p>4秒 運営が25分に更新</p>}
          <strong>
            {r.second}秒 {r.visitor} {r.status} {r.body}
          </strong>
          <div>{r.route.join(" → ")}</div>
          <small>
            関数 {r.calls}回 · 読み取り {r.reads}回
          </small>
        </div>
      ))}
      <RunDetails title="実行時の構成">
        {run.d.edges.map((e) => (
          <p key={e.from + e.to}>
            {names[e.from]} → {names[e.to]}
          </p>
        ))}
        <Settings d={run.d} edit={() => {}} busy />
      </RunDetails>
    </section>
  );
}
export function Festival({ onLeave }: { onLeave: () => void }) {
  const environment = useExecutionEnvironment();
  const [d, setDiagram] = useState(initial);
  const [extra, setExtra] = useState(false);
  const [current, setCurrent] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const missing = gap(d);
  function edit(next: Diagram) {
    if (current) setHistory([current, ...history]);
    setCurrent(null);
    setFailed(false);
    setDiagram(next);
  }
  async function start() {
    if (missing || busy) return;
    edit(d);
    setBusy(true);
    try {
      const rows = await execution.request(
        "来場者のアクセスを再現",
        new URL("/api/festival", location.origin).href,
        report(d),
        d,
        undefined,
        (records) => ({
          lines: records.map(({ second, visitor, route, status, body }) => {
            const path = route
              .map((step) => (step === "REST API" ? "API Gateway (REST API)" : step))
              .join(" → ");
            return `模擬アクセス ${second}秒 ${visitor} ${path} → ${status}${body ? " " + body : ""}`;
          }),
        }),
      );
      setCurrent({ id: crypto.randomUUID(), d, rows });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const requirements = current ? assess(current.rows, extra) : [];
  const next = requirements.find((r) => r.status !== "achieved")?.nextAction;
  const progress: Progress = busy
    ? {
        state: "pending",
        attemptId: "festival",
        message: "待ち時間を更新し、応答を確認しています。",
      }
    : current
      ? evaluated(
          { attemptId: current.id, evaluatedFor: current.id, requirements },
          next ? { text: next } : null,
        )
      : {
          state: "idle",
          next: {
            text: failed
              ? "記録を取得できないため判定を保留しました。もう一度試してください。"
              : (missing ?? "来場者のアクセスを再現してください。"),
            targetId: missing ? "challenge-design" : "challenge-controls",
          },
        };
  return (
    <main className="workbench festival">
      <WorkbenchHeader onLeave={onLeave} />
      <EnvironmentNotice environment={environment} />
      <ChallengeWorkbench
        grading="automatic"
        environment={environment.state}
        busy={busy}
        scope={extra ? "extra" : "basic"}
        celebrate="requirements"
        progress={progress}
        brief={
          <RequirementPanel
            challenge={challenge}
            followUp={extra}
            onChangeStep={setExtra}
            disabled={busy}
            note="「マップを開く」と「待ち時間を調べる」から配信先へ矢印を引き、実行欄で設定を選んでください。DynamoDB は AWS Emulator で動かし、配信・アクセス制御・関数は模擬します。"
          />
        }
        design={<Design d={d} edit={edit} busy={busy} />}
        controls={
          <>
            <Settings d={d} edit={edit} busy={busy} />
            <button
              type="button"
              className="primary"
              disabled={!!missing || busy || environment.state !== "ready"}
              onClick={start}
            >
              来場者のアクセスを再現
            </button>
          </>
        }
        observations={current && <Results run={current} />}
        history={history.map((run, i) => (
          <RunDetails key={run.id} title={"過去の実行 " + (history.length - i)}>
            <Results run={run} />
          </RunDetails>
        ))}
      />
    </main>
  );
}
