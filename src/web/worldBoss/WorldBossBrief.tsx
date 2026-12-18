import { StepArt } from "../Workshop.tsx";
import type { ReactNode } from "react";
import { WORLD_BOSS_CHALLENGE } from "../../domain/worldBoss/challenge.ts";
import { LOCAL_COMPONENT_NOTE } from "../../domain/worldBoss/component.ts";

export const WorldBossBrief = ({ children }: { children: ReactNode }) => (
  <aside className="requirement" aria-label="お題の要件">
    <p className="eyebrow">
      <StepArt index={0} />
      お題
    </p>
    <h1 className="requirement-title">{WORLD_BOSS_CHALLENGE.title}</h1>
    <p className="requirement-goal">{WORLD_BOSS_CHALLENGE.brief}</p>
    <details className="follow-up">
      <summary>追加の条件を開く（最初の設計を試したあとで）</summary>
      <ul>
        {WORLD_BOSS_CHALLENGE.addedConditions.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ul>
    </details>
    <h2 className="requirement-heading">図の部品</h2>
    <p>
      端末、受付、集計ワーカー、通知配送は「{LOCAL_COMPONENT_NOTE}」です。AWS
      のサービスや広域のネットワークを再現したものではありません。DynamoDB テーブルと SQS
      キューは、手元のエミュレーター上のリソースに対応します。
    </p>
    <p className="requirement-note">
      達成したかどうかは、要件を決めた人が判断します。KUZUMU
      が示すのは、構成・流した入力・観察した結果です。
    </p>
    {children}
  </aside>
);
