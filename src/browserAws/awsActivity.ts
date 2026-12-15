export type ActivityTone = "info" | "ready" | "failed";

// ターミナルの 1 行に出す、タブの中の AWS の出来事
export type AwsActivity = { kind: "lifecycle"; text: string; tone: ActivityTone };

export type AwsActivityEntry = AwsActivity & { id: number; at: number };

// 上限を超えた分は古いものから捨てる
export const appendActivity = (
  entries: readonly AwsActivityEntry[],
  entry: AwsActivityEntry,
  limit: number,
): readonly AwsActivityEntry[] => {
  const appended = [...entries, entry];
  return appended.slice(Math.max(appended.length - Math.max(limit, 0), 0));
};
