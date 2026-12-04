import { DECLARATION_PROMPT, type DesignerDeclaration } from "../../domain/worldBoss/challenge.ts";

// 書きかけの宣言。空の項目があってもよい
export type DeclarationDraft = Record<keyof DesignerDeclaration, string>;

export const EMPTY_DECLARATION: DeclarationDraft = {
  lastHitRule: "",
  attackButtonPromise: "",
  displayDelayTolerance: "",
};

const DECLARATION_ITEMS: (keyof DesignerDeclaration)[] = [
  "lastHitRule",
  "attackButtonPromise",
  "displayDelayTolerance",
];

const DECLARATION_ROWS = 2;

type DeclarationFormProps = {
  draft: DeclarationDraft;
  onChange: (draft: DeclarationDraft) => void;
};

export const DeclarationForm = ({ draft, onChange }: DeclarationFormProps) => (
  <section className="declaration" aria-labelledby="declaration-heading">
    <h2 id="declaration-heading" className="requirement-heading">
      設計者の宣言（実験の前に書く）
    </h2>
    {DECLARATION_ITEMS.map((item) => (
      <label key={item} className="field">
        <span>{DECLARATION_PROMPT[item]}</span>
        <textarea
          rows={DECLARATION_ROWS}
          value={draft[item]}
          data-declaration-item={item}
          onChange={(event) => onChange({ ...draft, [item]: event.target.value })}
        />
      </label>
    ))}
    <p className="requirement-note">
      採点には使いません。実験の結果と見比べるために、実行の横に出したままにします。ページを再読み込みすると消えます。
    </p>
  </section>
);
