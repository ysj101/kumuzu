import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";
import { useState } from "react";
import { WORLD_BOSS_CHALLENGE } from "../../domain/worldBoss/challenge.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../../domain/worldBoss/configurationSnapshot.ts";
import {
  REFERENCE_SYNC_CONFIGURATION,
  REFERENCE_ASYNC_CONFIGURATION,
} from "../../domain/worldBoss/referenceConfigurations.ts";
import { historyRowsOf, type HistoryRow } from "../../domain/worldBoss/observationHistory.ts";
import { attackLabelsOf } from "../../domain/worldBoss/attackNaming.ts";
import { latestConfirmedObservationOf } from "../../domain/worldBoss/confirmedObservation.ts";
import { AOI_FIRST_ATTACK_ID } from "../../domain/worldBoss/experimentMenu.ts";
import { attackResponseReadingOf } from "../../domain/worldBoss/runReading.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";
import type { RunRecord } from "../../domain/worldBoss/runRecords.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import type { ExecutionEnvironment } from "../runtime/executionEnvironment.ts";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import { ComponentGlyph } from "./ComponentGlyph.tsx";
import { AttackOrders } from "./ObservationHistory.tsx";
import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { lessonProgress } from "./battleProgress.ts";
import { TroubleNotice } from "./TroubleNotice.tsx";
import type { WorldBossRunState, LessonAction } from "./useWorldBossRun.ts";
import "./firstBattle.css";

type Props = {
  environment: ExecutionEnvironment;
  session: WorldBossRunState;
  onLeave: () => void;
  onExplore: () => void;
};
const Boss = ({ defeated }: { defeated: boolean }) => (
  <svg className="first-boss" viewBox="0 0 120 86" aria-hidden="true" fill="none">
    <ellipse cx="60" cy="78" rx="40" ry="5" fill="#ced9dc" />
    <g stroke="#182d40" strokeWidth="3" strokeLinejoin="round">
      <path fill="#ffc756" d="M40 32Q19 34 10 6Q3 45 33 53M80 32Q101 34 110 6Q117 45 87 53" />
      <path fill="#54758f" d="M23 58L29 28 43 16H77L91 28 97 58 78 75H42Z" />
      <path fill="#182d40" d="M32 38L60 45 88 38 83 59 60 67 37 59Z" />
      <path fill="#ffcf69" d="M60 5L70 20 60 36 50 20Z" />
      <path
        stroke={defeated ? "white" : "#ffcf69"}
        strokeWidth="4"
        strokeLinecap="round"
        d={defeated ? "M41 48l8 8m0-8-8 8M71 48l8 8m0-8-8 8" : "M40 48l10 4M80 48l-10 4"}
      />
    </g>
  </svg>
);

const savedBoss = (record: RunRecord | null) => {
  const read = latestConfirmedObservationOf(record?.observations ?? []);
  return read.status === "observed" && read.laterObservationCount === 0
    ? read.confirmed.boss
    : null;
};
const savedState = (record: RunRecord | null) => {
  const boss = savedBoss(record);
  if (!boss) return "未確認";
  return (
    "HP " +
    boss.confirmedHp +
    "・" +
    (boss.lastHit ? "勝者 " + PLAYER_LABEL[boss.lastHit.winnerPlayerId] : "勝者未確定")
  );
};

const NodeResult = ({
  title,
  kind,
  description,
  status,
  rows,
}: {
  title: string;
  kind: "sqsQueue" | "dynamoDbTable" | "reception" | "tallyWorker";
  description: string;
  status: string;
  rows: HistoryRow[];
}) => {
  const failed = rows.some((row) => row.status === "failed");
  return (
    <details className="lesson-node" data-failed={failed}>
      <summary>
        <ComponentGlyph kind={kind} sizePx={36} />
        <span>
          <strong>{title}</strong>
          <small>{description}</small>
        </span>
        <b>{failed ? "失敗" : status}</b>
      </summary>
      {rows.length === 0 ? (
        <p>まだ記録がありません。</p>
      ) : (
        rows.map((row) => (
          <p key={row.sequence}>
            {row.provenance} <code>{row.attackId}</code> {row.detail}
          </p>
        ))
      )}
    </details>
  );
};

const Link = ({ children }: { children: string }) => (
  <span className="lesson-arrow">{children}</span>
);

const Route = ({ queued, record }: { queued: boolean; record: RunRecord | null }) => {
  const rows = historyRowsOf(record?.observations ?? []);
  const at = (...points: HistoryRow["point"][]) => rows.filter((row) => points.includes(row.point));
  const sent = at("enqueued").some((row) => row.status === "observed");
  const confirmed = at("confirmed").some((row) => row.status === "observed");
  const worker = at("workerStopped", "workerResumed").at(-1);
  const saved = savedState(record);
  return (
    <div className="lesson-route">
      <NodeResult
        title={COMPONENT_KIND_LABEL.reception}
        kind="reception"
        description={queued ? "登録を待って応答" : "更新を待って応答"}
        status={queued ? (sent ? "受付済み" : "未確認") : confirmed ? "命中確定" : "未確認"}
        rows={at("pressed", "accepted", "terminalReflected")}
      />
      {queued && (
        <>
          <Link>送信</Link>
          <NodeResult
            title="SQS"
            kind="sqsQueue"
            description="攻撃を預かる"
            status={sent ? "送信成功" : "未確認"}
            rows={at("enqueued")}
          />
          <Link>受信</Link>
          <NodeResult
            title={COMPONENT_KIND_LABEL.tallyWorker}
            kind="tallyWorker"
            description="HPを計算"
            status={
              worker?.point === "workerStopped"
                ? "停止中"
                : confirmed
                  ? "集計済み"
                  : worker
                    ? "再開"
                    : "未確認"
            }
            rows={at("workerStopped", "workerResumed", "confirmed")}
          />
        </>
      )}
      <Link>更新</Link>
      <NodeResult
        title="DynamoDB"
        kind="dynamoDbTable"
        description="HPと勝者を記録"
        status={saved}
        rows={at("confirmed", "confirmedStateRead")}
      />
    </div>
  );
};

export const FirstBattle = ({ environment, session, onLeave, onExplore }: Props) => {
  const [configuration, setConfiguration] = useState(REFERENCE_SYNC_CONFIGURATION);
  const [direct, setDirect] = useState<RunRecord | null>(null);
  const [paused, setPaused] = useState<RunRecord | null>(null);
  const [resumed, setResumed] = useState<RunRecord | null>(null);
  const [extended, setExtended] = useState(false);
  const [race, setRace] = useState<RunRecord | null>(null);
  const { busy, trouble, records, active } = session;
  const resolution = resolveConfiguration(snapshotConfiguration(configuration));
  const queued = resolution.status === "resolved" && resolution.execution.mode === "async";
  const action: LessonAction = !queued
    ? "direct"
    : !paused
      ? "queue"
      : !resumed
        ? "resume"
        : "race";
  const execute = async () => {
    const result = await session.lesson(configuration, action);
    if (!result) return;
    switch (action) {
      case "direct":
        setDirect(result);
        break;
      case "queue":
        setPaused(result);
        break;
      case "resume":
        setResumed(result);
        break;
      case "race":
        setRace(result);
        break;
    }
  };
  const leave = async () => {
    if (busy) return;
    await session.endActive();
    onLeave();
  };
  const failed = records?.find((r) => r.run.runId === active?.run.runId) ?? null;
  const basic = resumed ?? paused;
  const record = trouble ? failed : queued ? (extended && race ? race : basic) : direct;
  const saved = savedState(record);
  const insert = direct !== null && !queued;
  return (
    <div className="first-battle">
      <WorkbenchHeader onLeave={() => void leave()} />
      <EnvironmentNotice environment={environment} />
      <main>
        <ChallengeWorkbench
          busy={busy}
          grading="automatic"
          scope={extended ? "race" : "basic"}
          celebrate={trouble ? "none" : "requirements"}
          layout="lesson"
          environment={environment.state}
          progress={
            trouble
              ? { state: "idle", next: { text: "実験を最初からやり直してください。" } }
              : basic
                ? extended
                  ? lessonProgress(race?.run ?? basic.run, race, "race")
                  : lessonProgress(basic.run, basic, "queued")
                : {
                    state: "idle",
                    next: {
                      text: queued
                        ? "集計を止めて攻撃を送ってください。"
                        : "受付の後にSQSを追加してください。直結での攻撃も試せます。",
                    },
                  }
          }
          brief={
            <>
              <h1>{WORLD_BOSS_CHALLENGE.title}</h1>
              <p>
                ボスの残りHPは1です。
                <br />
                HPの計算を止めている間も攻撃を受け付けてください。
                <br />
                計算を再開したら、最後の一撃を記録してください。
              </p>
            </>
          }
          design={
            <section className="lesson-board" aria-label="攻撃の構成">
              <header>
                <h2>{queued ? "SQS経由" : "DynamoDBに直結"}</h2>
                <span>
                  <Boss defeated={savedBoss(record)?.confirmedHp === 0} />
                  {record ? saved : "初期HP 1"}
                </span>
              </header>
              <Route queued={queued} record={record} />
              <p className="hint">部品を開くと実行記録を確認できます。</p>
            </section>
          }
          controls={
            <>
              <div className="lesson-controls">
                {trouble ? (
                  <>
                    <TroubleNotice trouble={trouble} />
                    <button
                      disabled={busy}
                      onClick={() => {
                        setDirect(null);
                        setPaused(null);
                        setResumed(null);
                        setRace(null);
                        setExtended(false);
                        setConfiguration(REFERENCE_SYNC_CONFIGURATION);
                        void session.reloadRecord();
                      }}
                    >
                      最初からやり直す
                    </button>
                  </>
                ) : (
                  <>
                    {!queued && (
                      <button
                        disabled={busy}
                        onClick={() => setConfiguration(REFERENCE_ASYNC_CONFIGURATION)}
                      >
                        受付の後にSQSを追加
                      </button>
                    )}
                    {!insert && !resumed && (
                      <button
                        disabled={busy || environment.state !== "ready"}
                        onClick={() => void execute()}
                      >
                        {busy
                          ? "実行中…"
                          : !queued
                            ? "攻撃を1件送る"
                            : !paused
                              ? direct
                                ? "集計を止めて同じ攻撃を送る"
                                : "集計を止めて攻撃を送る"
                              : "集計を再開"}
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          }
          observations={
            <>
              {direct && resumed && paused && (
                <section className="lesson-compare">
                  <h2>同じ攻撃の結果を比べる</h2>
                  <table>
                    <thead>
                      <tr>
                        <th>構成</th>
                        <th>応答</th>
                        <th>応答時の保存結果</th>
                        <th>再開後</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th>Lambda（受付） → DynamoDB</th>
                        <td>{attackResponseReadingOf(direct, AOI_FIRST_ATTACK_ID).text}</td>
                        <td>{savedState(direct)}</td>
                        <td>停止なし</td>
                      </tr>
                      <tr>
                        <th>Lambda（受付） → SQS → Lambda（集計） → DynamoDB</th>
                        <td>{attackResponseReadingOf(paused, AOI_FIRST_ATTACK_ID).text}</td>
                        <td>{savedState(paused)}</td>
                        <td>{savedState(resumed)}</td>
                      </tr>
                    </tbody>
                  </table>
                </section>
              )}
              {resumed && !trouble && (
                <section className="lesson-advanced">
                  <button disabled={busy} onClick={() => setExtended(!extended)}>
                    {extended ? "基本要件に戻る" : "発展課題を開く"}
                  </button>
                  {extended && (
                    <>
                      <h2>発展課題 2人が同時に攻撃したら？</h2>
                      <button disabled={busy || !!trouble} onClick={() => void execute()}>
                        2人の攻撃を同時に送る
                      </button>

                      {race && !trouble && (
                        <>
                          <p>{savedState(race)}</p>
                          <AttackOrders
                            observations={race.observations}
                            labels={attackLabelsOf(race.observations)}
                          />
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
              <button className="quiet" disabled={busy} onClick={onExplore}>
                構成を自分で試す
              </button>
            </>
          }
        />
      </main>
    </div>
  );
};
