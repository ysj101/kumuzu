import type { AwsService } from "./awsWorkerProtocol.ts";

export type ActivityTone = "info" | "ready" | "failed";

export type AwsCallOutcome =
  | { kind: "answered"; statusCode: number; errorCode: string | null; detail: string | null }
  | { kind: "unanswered"; reason: string };

export type ExecutionActivity = {
  kind: "execution";
  executionId: number;
  challengeId: string;
  origin: "simulation" | "browser" | "local";
  operation: string;
  service?: string;
  detail?: string;
} & (
  | { phase: "started" }
  | { phase: "completed"; durationMs: number }
  | {
      phase: "failed";
      durationMs: number;
      reason: "disconnected" | "notFound" | "unanswered" | "failed";
    }
);

export type AwsActivity =
  | { kind: "trace"; executionId: number; text: string }
  | ExecutionActivity
  | { kind: "lifecycle"; text: string; tone: ActivityTone }
  | {
      kind: "call";
      service: AwsService;
      operation: string | null;
      target: string | null;
      outcome: AwsCallOutcome;
      durationMs: number;
      count: number;
    };

export type AwsActivityEntry = AwsActivity & { id: number; at: number };

type AwsCall = Extract<AwsActivity, { kind: "call" }>;

const isSameCall = (previous: AwsCall, next: AwsCall): boolean =>
  JSON.stringify([previous.service, previous.operation, previous.target, previous.outcome]) ===
  JSON.stringify([next.service, next.operation, next.target, next.outcome]);

// 受信の繰り返しのように同じ呼び出しが同じ結果で続いたら、前の行の回数を増やし、時刻と所要時間を新しいものにする
const appendOrRepeat = (
  entries: readonly AwsActivityEntry[],
  entry: AwsActivityEntry,
): AwsActivityEntry[] => {
  const previous = entries.at(-1);
  if (previous?.kind === "call" && entry.kind === "call" && isSameCall(previous, entry)) {
    const repeated = { ...previous, at: entry.at, durationMs: entry.durationMs };
    return [...entries.slice(0, -1), { ...repeated, count: previous.count + entry.count }];
  }
  return [...entries, entry];
};

// 上限を超えた分は古いものから捨てる
export const appendActivity = (
  entries: readonly AwsActivityEntry[],
  entry: AwsActivityEntry,
  limit: number,
): readonly AwsActivityEntry[] => {
  const appended = appendOrRepeat(entries, entry);
  return appended.slice(Math.max(appended.length - Math.max(limit, 0), 0));
};
