import { WORLD_BOSS_TABLE_NAME } from "../../domain/worldBoss/storageBinding.ts";
import { StepArt } from "../Workshop.tsx";
import type { ReactNode } from "react";
import { WORLD_BOSS_CHALLENGE } from "../../domain/worldBoss/challenge.ts";
import { LOCAL_COMPONENT_NOTE } from "../../domain/worldBoss/component.ts";

export const WorldBossBrief = ({
  children,
  onExample,
}: {
  children: ReactNode;
  onExample: () => void;
}) => (
  <aside className="requirement" aria-label="お題の要件">
    <h1 className="requirement-title">
      <StepArt index={0} />
      世界ボス戦
    </h1>
    <ul className="boss-goals">
      <li>攻撃にすぐ応答</li>
      <li>全員でHPを共有</li>
      <li>最後の一撃は1人だけ</li>
    </ul>
    <details>
      <summary>追加条件</summary>
      <ul>
        {WORLD_BOSS_CHALLENGE.addedConditions.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ul>
    </details>
    <details>
      <summary>設計メモ（任意）</summary>
      {children}
    </details>
    <details>
      <summary>教材の仕組み</summary>
      <p>
        端末、受付、集計ワーカー、通知配送は「{LOCAL_COMPONENT_NOTE}」です。AWS
        のサービスや広域のネットワークを再現したものではありません。DynamoDB テーブルと SQS
        キューは手元のエミュレーターで動きます。保存先は共通のテーブル{" "}
        <code>{WORLD_BOSS_TABLE_NAME}</code> で、実行IDごとに記録します。
      </p>
      <p className="requirement-note">
        達成したかどうかは、要件を決めた人が判断します。KUZUMU
        が示すのは、構成・流した入力・観察した結果です。
      </p>
    </details>
    <button type="button" className="quiet" onClick={onExample}>
      対戦例を見る
    </button>
  </aside>
);
