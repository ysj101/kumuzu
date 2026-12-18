import { useState } from "react";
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

type ChallengePickerProps = {
  onOpen: (challenge: Challenge) => void;
  onOpenWorldBoss: () => void;
};

export const ChallengePicker = ({ onOpen, onOpenWorldBoss }: ChallengePickerProps) => {
  const [pastedText, setPastedText] = useState("");
  const pastedChallenge = challengeFromPastedText(pastedText);
  const environment = useExecutionEnvironment();
  const { mode } = activeRuntime();
  const designUnsupported = unsupportedReasonOf(mode, "design");
  const worldBossUnsupported = unsupportedReasonOf(mode, "worldBoss");

  return (
    <main className="picker" data-runtime-state={environment.state}>
      <header className="picker-header">
        <p className="wordmark">kumuzu</p>
        <h1>お題を開く</h1>
        <p>AWS のサービスをつないで、送ったデータがどこに届くかを確かめましょう。</p>
      </header>

      <ExecutionModePanel environment={environment} />

      <section aria-labelledby="builtin-heading">
        <h2 id="builtin-heading">収録お題</h2>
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
              <span className="challenge-row-goal">{WORLD_BOSS_CHALLENGE.brief}</span>
              <span className="challenge-row-tag">追加の条件あり</span>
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
    </main>
  );
};
