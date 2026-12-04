import { DECLARATION_PROMPT } from "../../domain/worldBoss/challenge.ts";
import { DECLARATION_ITEMS, type DeclarationDraft } from "../../domain/worldBoss/runDeclaration.ts";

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
      採点には使いません。実行を始めるときと、入力を流し直すときに、その時点の宣言を実行に付けて保存します。書かなかった項目は未記入として残ります。実行の一覧と比較で見られます。
    </p>
  </section>
);
