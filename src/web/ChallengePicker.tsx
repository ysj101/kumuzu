import { useRef, useState } from "react";
import {
  BUILTIN_CHALLENGES,
  challengeFromPastedText,
  type Challenge,
} from "../domain/challenge.ts";
import { WORLD_BOSS_CHALLENGE } from "../domain/worldBoss/challenge.ts";
import { DistributionNotice } from "./DistributionNotice.tsx";
import { useExecutionEnvironment } from "./useExecutionEnvironment.ts";
import { ExecutionModePanel } from "./ExecutionModePanel.tsx";
import { activeRuntime } from "./runtime/activeRuntime.ts";
import { unsupportedReasonOf } from "./runtime/challengeSupport.ts";

import { Brand, StepArt, Workshop } from "./Workshop.tsx";

const steps = [
  ["お題を選ぶ", "収録のお題や、自分で用意した要件から始めます。"],
  ["サービスをつなぐ", "AWSサービスを配置し、データの通り道を作ります。"],
  ["データを流す", "実行結果を見ながら、予想と違ったところを探します。"],
];
type ChallengePickerProps = {
  onOpen: (challenge: Challenge) => void;
  onOpenWorldBoss: () => void;
};

export const ChallengePicker = ({ onOpen, onOpenWorldBoss }: ChallengePickerProps) => {
  const choices = useRef<HTMLHeadingElement>(null);
  const requirements = useRef<HTMLTextAreaElement>(null);
  const guide = useRef<HTMLDialogElement>(null);
  const [help, setHelp] = useState(false);
  function showGuide(showHelp: boolean) {
    setHelp(showHelp);
    guide.current?.showModal();
  }
  const [pastedText, setPastedText] = useState("");
  const pastedChallenge = challengeFromPastedText(pastedText);
  const environment = useExecutionEnvironment();
  const { mode } = activeRuntime();
  const designUnsupported = unsupportedReasonOf(mode, "design");
  const worldBossUnsupported = unsupportedReasonOf(mode, "worldBoss");

  return (
    <main className="picker" data-runtime-state={environment.state}>
      <header className="home-header">
        <Brand />
        <nav aria-label="ガイド">
          <button onClick={() => showGuide(false)}>デモのサービス</button>
          <button onClick={() => showGuide(true)}>
            <span aria-hidden="true">?</span> 使い方
          </button>
        </nav>
      </header>
      <section className="hero">
        <div className="intro">
          <h1>
            組んで、動かす。
            <br />
            <span>設計がわかる。</span>
          </h1>
          <p>
            AWSのサービスをブロックのようにつないで、
            <br className="wide-break" />
            データを流そう。どこに届くか、予想できる？
          </p>
          <div className="actions">
            <button className="start" onClick={() => choices.current?.focus()}>
              お題を選ぶ <span aria-hidden="true">→</span>
            </button>
            <button onClick={() => requirements.current?.focus()}>
              <span aria-hidden="true">＋</span> 自分の要件で始める
            </button>
          </div>
        </div>
        <Workshop />
      </section>
      <ol className="steps" aria-label="設計の流れ">
        {steps.map(([title, body], index) => (
          <li key={title}>
            <StepArt index={index} />
            <div>
              <h2>{title}</h2>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ol>

      <dialog ref={guide} aria-labelledby="guide-title">
        <div className="panel">
          <div className="panel-heading">
            <h2 id="guide-title">{help ? "設計の進め方" : "デモのサービス"}</h2>
            <button aria-label="閉じる" onClick={() => guide.current?.close()}>
              ×
            </button>
          </div>
          {help ? (
            <>
              <p>
                収録お題を選ぶか、自分の要件を貼り付けて始めます。サービスを選んで配置したら、「つなぐ」で接続します。
              </p>
              <p>
                注文配送のお題では、入力を流したあとに「受信して調べる」を押し、届いた注文IDを確認します。
              </p>
            </>
          ) : (
            <>
              <h3>Amazon SNS</h3>
              <p>トピックに発行したメッセージを、購読しているキューに配信します。</p>
              <h3>Amazon SQS</h3>
              <p>メッセージをキューにため、受け取る側のタイミングで取り出せます。</p>
            </>
          )}
        </div>
      </dialog>
      <div className="catalog">
        <ExecutionModePanel environment={environment} />

        <section aria-labelledby="builtin-heading">
          <h2 id="builtin-heading" tabIndex={-1} ref={choices}>
            収録お題
          </h2>
          <ul className="challenge-list">
            {BUILTIN_CHALLENGES.map((challenge) => (
              <li key={challenge.title}>
                <button
                  type="button"
                  className="challenge-row"
                  disabled={designUnsupported !== null}
                  onClick={() => onOpen(challenge)}
                >
                  <span className="challenge-row-title">{challenge.title}</span>
                  <span className="challenge-row-goal">{challenge.goal}</span>
                  {challenge.followUp !== null && (
                    <span className="challenge-row-tag">追加要件あり</span>
                  )}
                  {designUnsupported !== null && (
                    <span className="challenge-row-unsupported">{designUnsupported}</span>
                  )}
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="challenge-row"
                disabled={worldBossUnsupported !== null}
                onClick={onOpenWorldBoss}
              >
                <span className="challenge-row-title">{WORLD_BOSS_CHALLENGE.title}</span>
                <span className="challenge-row-goal">
                  ボスの残りHPは1。二人の攻撃、どちらが先に届く？
                </span>
                {worldBossUnsupported !== null && (
                  <span className="challenge-row-unsupported">{worldBossUnsupported}</span>
                )}
              </button>
            </li>
          </ul>
        </section>

        <section aria-labelledby="paste-heading">
          <h2 id="paste-heading">要件文を貼り付ける</h2>
          <p className="hint">自分で書いた要件や、出題者・AI が用意した要件をそのまま使えます。</p>
          <textarea
            ref={requirements}
            aria-labelledby="paste-heading"
            value={pastedText}
            onChange={(event) => setPastedText(event.target.value)}
            rows={7}
            placeholder="例：写真を投稿したら、縮小版を作って保存したい。"
          />
          <button
            type="button"
            className="primary"
            disabled={pastedChallenge === undefined || designUnsupported !== null}
            onClick={() => pastedChallenge !== undefined && onOpen(pastedChallenge)}
          >
            この要件で設計を始める
          </button>
          {designUnsupported !== null && <p className="hint">{designUnsupported}</p>}
        </section>

        <DistributionNotice />
      </div>
    </main>
  );
};
