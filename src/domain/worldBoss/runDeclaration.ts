import { DECLARATION_PROMPT, type DesignerDeclaration, type RunDeclaration } from "./challenge.ts";

// 書きかけの宣言。空の項目があってもよい
export type DeclarationDraft = Record<keyof DesignerDeclaration, string>;

export const EMPTY_DECLARATION: DeclarationDraft = {
  lastHitRule: "",
  attackButtonPromise: "",
  displayDelayTolerance: "",
};

export const DECLARATION_ITEMS: (keyof DesignerDeclaration)[] = [
  "lastHitRule",
  "attackButtonPromise",
  "displayDelayTolerance",
];

export const UNDECLARED_LABEL = "未記入";

// 実行に付ける宣言。空白だけの項目は、書かなかった項目として持たない
export const runDeclarationOf = (draft: DeclarationDraft): RunDeclaration =>
  Object.fromEntries(
    DECLARATION_ITEMS.flatMap((item) => {
      const written = draft[item].trim();
      return written === "" ? [] : [[item, written]];
    }),
  );

// 宣言を「問い：答え」の行にする。書かなかった項目は未記入と示す
export const declarationLinesOf = (declaration: RunDeclaration): string[] =>
  DECLARATION_ITEMS.map(
    (item) => `${DECLARATION_PROMPT[item]}：${declaration[item] ?? UNDECLARED_LABEL}`,
  );
