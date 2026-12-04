export type Challenge = {
  title: string;
  goal: string;
  constraints: string[];
  // 設計のあとで出題者が足す要件。最初の設計に影響しないよう、画面では開くまで隠す
  followUp: string | null;
  sampleInput: string;
};

const DEFAULT_SAMPLE_INPUT = '{"orderId":"A-001"}';
const PASTED_TITLE_MAX_LENGTH = 40;

export const BUILTIN_CHALLENGES: Challenge[] = [
  {
    title: "注文を配送担当に知らせる",
    goal: "注文を受け付けたら、配送担当に知らせてください。",
    constraints: [
      "注文は注文 ID 付きのイベントとして 1 件ずつ流れてくる",
      "配送担当は、自分の都合のよいときに注文を受け取る",
    ],
    followUp:
      "同じ注文を監査担当にも渡したい。監査側の処理を止めている間も、配送側は注文を受け取りたい。",
    sampleInput: DEFAULT_SAMPLE_INPUT,
  },
];

const titleOf = (requirementText: string): string => {
  const firstLine = requirementText.split(/\r?\n/).find((line) => line.trim() !== "") ?? "";
  const characters = [...firstLine.trim()];
  return characters.length > PASTED_TITLE_MAX_LENGTH
    ? `${characters.slice(0, PASTED_TITLE_MAX_LENGTH).join("")}…`
    : characters.join("");
};

// 利用者や外部の AI が用意した要件文を、そのままお題として扱う
export const challengeFromPastedText = (pastedText: string): Challenge | undefined => {
  const requirementText = pastedText.trim();
  if (requirementText === "") {
    return undefined;
  }
  return {
    title: titleOf(requirementText),
    goal: requirementText,
    constraints: [],
    followUp: null,
    sampleInput: DEFAULT_SAMPLE_INPUT,
  };
};
