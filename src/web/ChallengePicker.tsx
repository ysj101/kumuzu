import {
  reservationChallenge,
  BUILTIN_CHALLENGES,
  privateDatabaseChallenge,
  WORLD_BOSS_CHALLENGE,
  WORLD_BOSS_SUMMARY,
} from "../domain/catalog.ts";
import { useLayoutEffect, useRef, useState } from "react";
import type { Challenge } from "../domain/challenge.ts";
import { useExecutionEnvironment } from "./useExecutionEnvironment.ts";
import { ExecutionModePanel } from "./ExecutionModePanel.tsx";
import { activeRuntime } from "./runtime/activeRuntime.ts";
import { unsupportedReasonOf } from "./runtime/challengeSupport.ts";

import { Brand, StepArt, Workshop } from "./Workshop.tsx";

const steps = [
  ["要件を読む", "お題を選び、何を実現したいのか、どんな制約があるのかを整理します。"],
  ["構成を考える", "何を優先するかを決め、必要なAWSサービスを組み合わせます。"],
  ["設計を見直す", "動かして要件を満たせるか確かめ、別の構成と比べます。"],
];
type ChallengePickerProps = {
  fullScreen: boolean;
  onShowCatalog: () => void;
  onHome: () => void;
  onOpen: (challenge: Challenge) => void;
  onStartGuide: () => void;
  onOpenWorldBoss: () => void;
  onOpenReservation: () => void;
  onOpenPrivateDatabase: () => void;
};

type ChallengeRowProps = {
  title: string;
  summary?: string;
  unsupported: string | null;
  onOpen: () => void;
};

const ChallengeRow = ({ title, summary, unsupported, onOpen }: ChallengeRowProps) => (
  <li>
    <button
      type="button"
      className="challenge-row"
      disabled={unsupported !== null}
      onClick={onOpen}
    >
      <span className="challenge-row-title">{title}</span>
      {summary && <span className="challenge-row-goal">{summary}</span>}
      {unsupported !== null && <span className="challenge-row-unsupported">{unsupported}</span>}
    </button>
  </li>
);

export const ChallengePicker = ({
  fullScreen,
  onShowCatalog,
  onHome,
  onOpen,
  onOpenWorldBoss,
  onOpenReservation,
  onOpenPrivateDatabase,
  onStartGuide,
}: ChallengePickerProps) => {
  const picker = useRef<HTMLElement>(null);
  const choices = useRef<HTMLHeadingElement>(null);
  const guide = useRef<HTMLDialogElement>(null);
  const [help, setHelp] = useState(false);
  function showGuide(showHelp: boolean) {
    setHelp(showHelp);
    guide.current?.showModal();
  }
  const environment = useExecutionEnvironment();
  const { mode } = activeRuntime();
  const designUnsupported = unsupportedReasonOf(mode, "design");
  const worldBossUnsupported = unsupportedReasonOf(mode, "worldBoss");
  const privateDatabaseUnsupported = unsupportedReasonOf(mode, "privateDatabase");

  useLayoutEffect(() => {
    if (fullScreen) choices.current?.focus({ preventScroll: true });
  }, [fullScreen]);

  const list = (
    <ul className="challenge-list">
      {BUILTIN_CHALLENGES.map((challenge) => (
        <ChallengeRow
          key={challenge.title}
          title={challenge.title}
          unsupported={designUnsupported}
          onOpen={() => onOpen(challenge)}
        />
      ))}
      <ChallengeRow
        title={WORLD_BOSS_CHALLENGE.title}
        summary={WORLD_BOSS_SUMMARY}
        unsupported={worldBossUnsupported}
        onOpen={onOpenWorldBoss}
      />
      <ChallengeRow
        title={privateDatabaseChallenge.title}
        summary="注文画面を公開し、Web サーバーから注文を保存できるようにします。"
        unsupported={privateDatabaseUnsupported}
        onOpen={onOpenPrivateDatabase}
      />
      <ChallengeRow
        title={reservationChallenge.title}
        summary="残り1個に2人が申し込みます。先着と抽選で、誰に購入権を割り当てますか？"
        unsupported={unsupportedReasonOf(mode, "reservation")}
        onOpen={onOpenReservation}
      />
    </ul>
  );
  if (fullScreen) {
    return (
      <main className="picker catalog-page" data-runtime-state={environment.state}>
        <header className="home-header">
          <Brand onHome={onHome} />
          <button type="button" className="quiet" onClick={onHome}>
            ← トップへ
          </button>
        </header>
        <div className="catalog">
          <section aria-labelledby="builtin-heading">
            <h1 id="builtin-heading" tabIndex={-1} ref={choices}>
              お題
            </h1>
            {list}
          </section>
          <ExecutionModePanel environment={environment} />
        </div>
      </main>
    );
  }

  return (
    <main ref={picker} className="picker" data-runtime-state={environment.state}>
      <header className="home-header">
        <Brand onHome={() => picker.current?.scrollIntoView()} />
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
            自分で設計し、
            <br />
            <span>動かして試す。</span>
          </h1>
          <p>
            要件に合わせてAWSのサービスを組み合わせよう。
            <br className="wide-break" />
            なぜその構成を選んだのか、考えてみよう。
          </p>
          <div className="actions">
            <button className="start" onClick={onStartGuide} disabled={designUnsupported !== null}>
              初めての人はここから <span aria-hidden="true">→</span>
            </button>
            <button onClick={onShowCatalog}>
              お題を選ぶ <span aria-hidden="true">→</span>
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
              <p>お題の要件を読み、どんな構成なら実現できるか考えます。</p>
              <section>
                <h3>サービスを配置する</h3>
                <p>
                  サービスを構成図にドラッグします。
                  <br />
                  クリックすると自動で配置できます。
                </p>
              </section>
              <section>
                <h3>カードをつなぐ</h3>
                <p>カードの枠か「つなぐ」から、相手のカードまでドラッグします。</p>
                <p>
                  ボタンでつなぐ場合は、送信元の「つなぐ」、送信先の「ここへつなぐ」の順に押します。
                </p>
              </section>
              <section>
                <h3>注文が届いたか確かめる</h3>
                <p>
                  注文配送のお題では、注文を送ったあとに「受信して調べる」を押します。
                  <br />
                  届いた注文の ID を確認してください。
                </p>
              </section>
              <a className="license-link" href="./licenses.html">
                ライセンス
              </a>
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
          <h2 id="builtin-heading">お題</h2>
          {list}
        </section>
      </div>
    </main>
  );
};
