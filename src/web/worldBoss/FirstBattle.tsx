import { Brand } from "../Workshop.tsx";
import { useState } from "react";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import { EnvironmentNotice } from "../EnvironmentNotice.tsx";
import type { ExecutionEnvironment } from "../runtime/executionEnvironment.ts";
import { TroubleNotice } from "./TroubleNotice.tsx";
import { playLastHit } from "./useWorldBossRun.ts";
import "./firstBattle.css";

type Props = { environment: ExecutionEnvironment; onLeave: () => void; onExplore: () => void };

type Round = { prediction: PlayerId; result: Awaited<ReturnType<typeof playLastHit>> };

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

export const FirstBattle = ({ environment, onLeave, onExplore }: Props) => {
  const [delayed, setDelayed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState<Round | null>(null);
  const winner = round?.result.ok ? round.result.value : null;
  const predict = async (prediction: PlayerId) => {
    setBusy(true);
    setRound(null);
    try {
      setRound({ prediction, result: await playLastHit(delayed) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="first-battle">
      <header className="topbar">
        <Brand />
        <button type="button" className="quiet" disabled={busy} onClick={onLeave}>
          お題を選び直す
        </button>
      </header>
      <EnvironmentNotice environment={environment} />
      <main>
        <Boss defeated={winner !== null} />
        <strong className="first-hp">ボスのHP {winner ? 0 : 1}</strong>
        <div aria-live="polite">
          <h1>
            {busy
              ? "攻撃中…"
              : winner
                ? PLAYER_LABEL[winner] + "の勝ち！"
                : "最後の一撃は誰のもの？"}
          </h1>
          {winner ? (
            <>
              <p>
                {round?.prediction === winner ? "正解！ " : ""}
                {winner === "ren"
                  ? "レンの攻撃が先に届きました。"
                  : "アオイの攻撃が先に届きました。"}
              </p>
              <div className="first-orders">
                {(["押した順", "届いた順"] as const).map((title, i) => {
                  const renFirst = i === 1 && winner === "ren";
                  return (
                    <div key={title}>
                      <span>{title}</span>
                      <b data-player={renFirst ? "ren" : "aoi"}>{renFirst ? "レン" : "アオイ"}</b>→
                      <b data-player={renFirst ? "aoi" : "ren"}>{renFirst ? "アオイ" : "レン"}</b>
                    </div>
                  );
                })}
              </div>
              <p>{delayed ? "通信の遅れで順番が逆転！" : "遅れがないと、押した順に届きます。"}</p>
            </>
          ) : (
            <p>
              アオイ、レンの順に攻撃。
              <br />
              {delayed ? "アオイの通信だけが遅れます。" : "今度は通信の遅れがありません。"}
            </p>
          )}
        </div>
        {round && !round.result.ok && <TroubleNotice trouble={round.result.trouble} />}
        <div className="first-actions">
          {winner ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                setDelayed(!delayed);
                setRound(null);
              }}
            >
              {delayed ? "遅れなしで試す" : "遅れありで試す"}
            </button>
          ) : (
            playerIdSchema.options.map((id) => (
              <button
                type="button"
                key={id}
                data-player={id}
                disabled={busy || environment.state !== "ready"}
                onClick={() => void predict(id)}
              >
                {PLAYER_LABEL[id]}
              </button>
            ))
          )}
        </div>
        <button type="button" className="first-explore" disabled={busy} onClick={onExplore}>
          構成を自分で試す
        </button>
      </main>
    </div>
  );
};
