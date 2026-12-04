import { useState } from "react";
import {
  BUILTIN_CHALLENGES,
  challengeFromPastedText,
  type Challenge,
} from "../domain/challenge.ts";
import { WORLD_BOSS_CHALLENGE } from "../domain/worldBoss/challenge.ts";

type ChallengePickerProps = {
  onOpen: (challenge: Challenge) => void;
  onOpenWorldBoss: () => void;
};

export const ChallengePicker = ({ onOpen, onOpenWorldBoss }: ChallengePickerProps) => {
  const [pastedText, setPastedText] = useState("");
  const pastedChallenge = challengeFromPastedText(pastedText);

  return (
    <main className="picker">
      <header className="picker-header">
        <p className="wordmark">kumuzu</p>
        <h1>お題を開く</h1>
        <p>
          お題を読み、AWS
          のサービスを置いてつなぎ、データを流して確かめます。構成は手元のエミュレーターで動きます。
        </p>
      </header>

      <section aria-labelledby="builtin-heading">
        <h2 id="builtin-heading">収録お題</h2>
        <ul className="challenge-list">
          {BUILTIN_CHALLENGES.map((challenge) => (
            <li key={challenge.title}>
              <button type="button" className="challenge-row" onClick={() => onOpen(challenge)}>
                <span className="challenge-row-title">{challenge.title}</span>
                <span className="challenge-row-goal">{challenge.goal}</span>
                {challenge.followUp !== null && (
                  <span className="challenge-row-tag">追加要件あり</span>
                )}
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="challenge-row" onClick={onOpenWorldBoss}>
              <span className="challenge-row-title">{WORLD_BOSS_CHALLENGE.title}</span>
              <span className="challenge-row-goal">{WORLD_BOSS_CHALLENGE.brief}</span>
              <span className="challenge-row-tag">追加の条件あり</span>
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
          disabled={pastedChallenge === undefined}
          onClick={() => pastedChallenge !== undefined && onOpen(pastedChallenge)}
        >
          この要件で設計を始める
        </button>
      </section>
    </main>
  );
};
