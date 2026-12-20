export type Challenge = {
  slug?: string;
  title: string;
  goal: string;
  constraints: string[];
  // 設計のあとで出題者が足す要件。最初の設計に影響しないよう、画面では開くまで隠す
  followUp: string | null;
  sampleInput: string;
};

const DEFAULT_SAMPLE_INPUT = '{"orderId":"A-001"}';
const PASTED_TITLE_MAX_LENGTH = 40;

const titleOf = (requirementText: string): string => {
  const firstLine = requirementText.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  const characters = [...firstLine.trim()];
  return characters.length > PASTED_TITLE_MAX_LENGTH
    ? `${characters.slice(0, PASTED_TITLE_MAX_LENGTH).join("")}…`
    : characters.join("");
};

// 利用者や外部の AI が用意した要件文を、そのままお題として扱う
export const challengeFromPastedText = (pastedText: string): Challenge | undefined => {
  const requirementText = pastedText;
  if (requirementText.trim() === "") {
    return undefined;
  }
  return {
    title: titleOf(requirementText.trim()),
    goal: requirementText,
    constraints: [],
    followUp: null,
    sampleInput: DEFAULT_SAMPLE_INPUT,
  };
};
