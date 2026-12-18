import { DECLARATION_PROMPT } from "../../domain/worldBoss/challenge.ts";
import { DECLARATION_ITEMS, type DeclarationDraft } from "../../domain/worldBoss/runDeclaration.ts";

const DECLARATION_ROWS = 2;

type DeclarationFormProps = {
  draft: DeclarationDraft;
  onChange: (draft: DeclarationDraft) => void;
};

export const DeclarationForm = ({ draft, onChange }: DeclarationFormProps) => (
  <div className="declaration">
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
    <p className="requirement-note">実行・再実行時のメモを保存し、履歴で比較できます。</p>
  </div>
);
