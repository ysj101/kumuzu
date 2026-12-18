import { StepArt } from "../Workshop.tsx";
import type { Challenge } from "../../domain/challenge.ts";

export const RequirementPanel = ({ challenge }: { challenge: Challenge }) => (
  <aside className="requirement" aria-label="お題の要件">
    <p className="eyebrow">
      <StepArt index={0} />
      お題
    </p>
    <h1 className="requirement-title">{challenge.title}</h1>
    <p className="requirement-goal">{challenge.goal}</p>
    {challenge.constraints.length > 0 && (
      <>
        <h2 className="requirement-heading">制約</h2>
        <ul className="requirement-constraints">
          {challenge.constraints.map((constraint) => (
            <li key={constraint}>{constraint}</li>
          ))}
        </ul>
      </>
    )}
    {challenge.followUp !== null && (
      <details className="follow-up">
        <summary>追加要件を開く（最初の設計を試したあとで）</summary>
        <p>{challenge.followUp}</p>
      </details>
    )}
    <p className="requirement-note">
      達成したかどうかは、要件を決めた人が判断します。KUZUMU
      が示すのは、構成・流した入力・観察した結果です。
    </p>
  </aside>
);
