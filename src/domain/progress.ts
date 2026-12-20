import type { Assessment } from "./assessment.ts";

export type NextAction = { text: string; targetId?: string };
export type Result = {
  attemptId: string;
  evaluatedFor: string;
  requirements: readonly Assessment[];
  experiment?: Assessment;
};

export type Progress =
  | { state: "idle"; next: NextAction }
  | { state: "pending"; attemptId: string; message: string }
  | {
      state: "evaluated";
      currentKey: string;
      result: Result;
      next: NextAction | null;
      onMismatch: NextAction;
    };

export type Grading =
  | { grading: "manual"; progress?: never }
  | {
      grading: "automatic";
      scope: "basic" | "extra" | "race";
      progress: Progress;
      celebrate: "requirements" | "experiment" | "none";
    };

export function summarize(requirements: readonly Assessment[]) {
  const required = requirements.filter((a) => a.status !== "out-of-scope");
  const achieved = required.filter((a) => a.status === "achieved").length;
  return {
    achieved,
    total: required.length,
    complete: required.length > 0 && achieved === required.length,
  };
}

export function presentProgress(progress: Progress) {
  if (progress.state === "idle") return { state: progress.state, next: progress.next } as const;
  if (progress.state === "pending")
    return { state: progress.state, next: { text: progress.message } } as const;
  if (progress.currentKey !== progress.result.evaluatedFor)
    return { state: "stale", previous: progress.result, next: progress.onMismatch } as const;
  const { result } = progress;
  const summary = summarize(result.requirements);
  return { state: "current", result, summary, next: progress.next } as const;
}

// 現在の図と記録から同期的に再評価できる課題で使う。過去の結果を渡す場合は判定時のキーを保持する。
export function evaluated(
  result: Result,
  next: NextAction | null,
  currentKey = result.evaluatedFor,
): Progress {
  return {
    state: "evaluated",
    currentKey,
    result,
    next,
    onMismatch: { text: "構成が変わりました。今の構成で新しく実験を始めてください。" },
  };
}
