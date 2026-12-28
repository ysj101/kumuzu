import { StepArt } from "./Workshop.tsx";
import type { Challenge } from "../domain/challenge.ts";

import "./requirements.css";

export type RequirementPanelProps = {
  challenge: Pick<Challenge, "title" | "goal" | "constraints" | "followUp">;
  routes?: [string, string][];
  followUp: boolean;
  onChangeStep: (followUp: boolean) => void;
  note: string;
  disabled?: boolean;
  extraConditions?: readonly string[];
};

export const RequirementPanel = ({
  challenge,
  routes,
  followUp,
  onChangeStep,
  note,
  disabled,
  extraConditions,
}: RequirementPanelProps) => (
  <aside className="requirement" aria-label="お題の要件">
    <p className="eyebrow">
      <StepArt index={0} />
      {challenge.followUp ? (followUp ? "STEP 2 / 2" : "STEP 1 / 2") : "お題"}
    </p>
    <h1 className="requirement-title">{challenge.title}</h1>
    {followUp && (
      <section className="follow-up active-requirement" role="status">
        <h2>追加要件</h2>
        <p>{challenge.followUp}</p>
        {extraConditions && (
          <ul className="requirement-constraints">
            {extraConditions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </section>
    )}
    <p className="requirement-goal">{challenge.goal}</p>
    {routes && (
      <section>
        <h2 className="requirement-heading">通信条件</h2>
        <dl className="requirement-routes">
          {routes.map(([route, rule]) => (
            <div key={route}>
              <dt>{route}</dt>
              <dd>{rule}</dd>
            </div>
          ))}
        </dl>
      </section>
    )}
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
      <div className="step-controls">
        {!followUp && <p>最初の設計を試したら、今の構成のまま次へ進めます。</p>}
        <button
          type="button"
          className={followUp ? "quiet" : "primary"}
          disabled={disabled}
          onClick={() => onChangeStep(!followUp)}
        >
          {followUp ? "← STEP 1 に戻る" : "追加要件に挑戦する →"}
        </button>
      </div>
    )}
    <p className="requirement-note">{note}</p>
  </aside>
);
