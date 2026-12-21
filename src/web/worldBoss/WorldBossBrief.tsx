import { StepArt } from "../Workshop.tsx";
import { WORLD_BOSS_CHALLENGE } from "../../domain/worldBoss/challenge.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";
import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";

const roles = [
  ["reception", "関数URLで攻撃を受け取り、端末に応答します。"],
  ["tallyWorker", "SQSから届いた攻撃でHPと勝者を確定します。"],
  ["notifier", "HPの更新を購読中の端末に配信します。"],
  ["dynamoDbTable", "HPと勝者を保存します。"],
  ["sqsQueue", "集計待ちの攻撃を預かります。標準キューでは、送信した順に届くとは限りません。"],
] as const;

export const WorldBossBrief = ({ onExample }: { onExample: () => void }) => (
  <aside className="requirement" aria-label="お題の要件">
    <h1 className="requirement-title">
      <StepArt index={0} />
      <span>{WORLD_BOSS_CHALLENGE.title}</span>
    </h1>
    <p>
      アオイとレンが同じボスを倒す協力ゲームです。2人の攻撃を受け付け、残りHPと勝者を記録する仕組みを作ってください。
    </p>
    <h2 className="requirement-heading">ゲームの要件</h2>
    <ul>
      <li>攻撃を受け付けたら、すぐに端末に応答する。実験では応答の有無を確認します。</li>
      <li>攻撃が命中するたびにHPを1減らし、両端末に同じ残りHPを表示する。</li>
      <li>DBでHPを0にした攻撃を最後の一撃とし、勝者を1人だけ記録する。</li>
    </ul>
    <h2 className="requirement-heading">攻撃の処理方法を選ぶ</h2>
    <p>
      構成図の「構成例を読み込む」で同期か非同期を選べます。どちらも両端末をLambda（受付）につなぎます。
    </p>
    <ul>
      <li>
        <strong>同期</strong> 受付でHPと勝者を確定します。Lambda（受付）をDynamoDB
        テーブルに直接つなぎます。
      </li>
      <li>
        <strong>非同期</strong> 集計を止めても攻撃を受け付けられます。Lambda（受付）→ SQS キュー →
        Lambda（集計）→ DynamoDB テーブルの順につなぎます。
      </li>
    </ul>
    <h2 className="requirement-heading">端末に残りHPを表示する</h2>
    <ul>
      <li>
        <strong>読直し</strong> 各端末で「表示を更新」を押すと、保存したHPを読み直せます。
      </li>
      <li>
        <strong>通知</strong>{" "}
        HPを自動で更新するには、同期ならLambda（受付）、非同期ならLambda（集計）をAppSync
        Eventsにつなぎ、そこから両端末につなぎます。
      </li>
    </ul>
    <h2 className="requirement-heading">部品の役割</h2>
    <p>端末は攻撃を送り、ボスのHPを表示します。</p>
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
    <details>
      <summary>追加条件</summary>
      <ul>
        {WORLD_BOSS_CHALLENGE.addedConditions.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ul>
    </details>
    <button type="button" className="quiet" onClick={onExample}>
      対戦例を見る
    </button>
  </aside>
);
