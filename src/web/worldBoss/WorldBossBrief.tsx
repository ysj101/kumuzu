import { WORLD_BOSS_TABLE_NAME } from "../../domain/worldBoss/storageBinding.ts";
import { StepArt } from "../Workshop.tsx";
import type { ReactNode } from "react";
import { WORLD_BOSS_CHALLENGE } from "../../domain/worldBoss/challenge.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";
import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";

const roles = [
  ["reception", "関数URLで攻撃を受け取り、端末に応答します。"],
  ["tallyWorker", "SQSから届いた攻撃でHPと勝者を確定します。"],
  ["notifier", "HPの更新を購読中の端末に配信します。"],
  ["dynamoDbTable", "HPと勝者を保存します。"],
  ["sqsQueue", "集計待ちの攻撃を預かります。"],
] as const;

export const WorldBossBrief = ({
  children,
  assessment,
  onExample,
}: {
  children: ReactNode;
  assessment: ReactNode;
  onExample: () => void;
}) => (
  <aside className="requirement" aria-label="お題の要件">
    <h1 className="requirement-title">
      <StepArt index={0} />
      <span>{WORLD_BOSS_CHALLENGE.title}</span>
    </h1>
    <ul className="boss-goals">
      <li>攻撃にすぐ応答</li>
      <li>全員でHPを共有</li>
      <li>最後の一撃は1人だけ</li>
    </ul>
    {assessment}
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
      <summary>部品の役割</summary>
      <p>端末は攻撃を送り、ボスのHPを表示します。</p>
      <h2 className="requirement-heading">AWSサービス</h2>
      <dl className="part-roles">
        {roles.map(([kind, description]) => (
          <div key={kind}>
            <dt>
              <ComponentGlyph kind={kind} sizePx={22} />
              {COMPONENT_KIND_LABEL[kind]}
            </dt>
            <dd>{description}</dd>
          </div>
        ))}
      </dl>
      <p className="requirement-note">
        LambdaとAppSync
        Eventsの動作はアプリ内で再現します。DynamoDBとSQSはエミュレーターで動きます。テーブル{" "}
        <code>{WORLD_BOSS_TABLE_NAME}</code> には実行IDごとに記録します。
      </p>
      <p className="requirement-note">結果を見て、自分の要件を満たしたか判断してください。</p>
    </details>
    <button type="button" className="quiet" onClick={onExample}>
      対戦例を見る
    </button>
  </aside>
);
