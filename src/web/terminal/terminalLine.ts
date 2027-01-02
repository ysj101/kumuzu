import type {
  ActivityTone,
  AwsActivityEntry,
  AwsCallOutcome,
} from "../../browserAws/awsActivity.ts";

const CLOCK_DIGITS = 2;
const MILLISECOND_DIGITS = 3;
const FIRST_ERROR_STATUS = 400;
const UNREADABLE_OPERATION = "（操作名を読めません）";

export type TerminalLine = { time: string; tag: string; text: string; tone: ActivityTone };

type AwsCallEntry = Extract<AwsActivityEntry, { kind: "call" }>;

const padded = (value: number, digits: number): string => String(value).padStart(digits, "0");

// 起動の段階は数百ミリ秒で進むので、ミリ秒まで出す
export const formatClockWithMilliseconds = (at: number): string => {
  const date = new Date(at);
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((value) => padded(value, CLOCK_DIGITS))
    .join(":");
  return `${clock}.${padded(date.getMilliseconds(), MILLISECOND_DIGITS)}`;
};

const outcomeText = (outcome: AwsCallOutcome): string =>
  outcome.kind === "unanswered"
    ? `応答なし（${outcome.reason}）`
    : [String(outcome.statusCode), outcome.errorCode, outcome.detail]
        .filter((part) => part !== null)
        .join(" ");

const toneOf = (outcome: AwsCallOutcome): ActivityTone =>
  outcome.kind === "answered" && outcome.statusCode < FIRST_ERROR_STATUS ? "info" : "failed";

const callText = ({ operation, target, outcome, durationMs, count }: AwsCallEntry): string =>
  [
    operation ?? UNREADABLE_OPERATION,
    target,
    "→",
    outcomeText(outcome),
    `${durationMs}ms`,
    count > 1 ? `×${count}` : null,
  ]
    .filter((part) => part !== null)
    .join(" ");

export const terminalLineOf = (entry: AwsActivityEntry): TerminalLine => {
  const time = formatClockWithMilliseconds(entry.at);
  if (entry.kind === "trace")
    return { time, tag: "記録", text: `#${entry.executionId} ${entry.text}`, tone: "info" };
  if (entry.kind === "execution") {
    const source = { simulation: "画面内", browser: "実行部", local: "ローカル" }[entry.origin];
    const failure = {
      disconnected: "未接続",
      notFound: "該当なし",
      unanswered: "応答なし",
      failed: "失敗",
    };
    const status =
      entry.phase === "started"
        ? "開始"
        : entry.phase === "completed"
          ? "完了"
          : failure[entry.reason];
    const elapsed = entry.phase === "started" ? "" : ` ${entry.durationMs}ms`;
    const detail = entry.detail ? `（${entry.detail}）` : "";
    const action = entry.service ? `${entry.service} ${entry.operation}` : entry.operation;
    return {
      time,
      tag: source,
      text: `#${entry.executionId} ${action} → ${status}${detail}${elapsed}`,
      tone: entry.phase === "failed" ? "failed" : entry.phase === "started" ? "info" : "ready",
    };
  }
  if (entry.kind === "lifecycle") {
    return { time, tag: "wasm", text: entry.text, tone: entry.tone };
  }
  return { time, tag: entry.service, text: callText(entry), tone: toneOf(entry.outcome) };
};
