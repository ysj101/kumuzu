import { appendActivity, type AwsActivity, type AwsActivityEntry } from "./awsActivity.ts";

export const MAX_ACTIVITY_ENTRIES = 500;

// タブのメモリにだけ持つ記録。entries() は変わるまで同じ配列を返す（useSyncExternalStore で読むため）
export type ActivityLog = {
  record: (activity: AwsActivity) => void;
  entries: () => readonly AwsActivityEntry[];
  subscribe: (listener: () => void) => () => void;
};

export const createActivityLog = (
  now: () => number,
  limit: number = MAX_ACTIVITY_ENTRIES,
): ActivityLog => {
  const listeners = new Set<() => void>();
  const current: { entries: readonly AwsActivityEntry[]; nextId: number } = {
    entries: [],
    nextId: 1,
  };
  return {
    record: (activity) => {
      current.entries = appendActivity(
        current.entries,
        { ...activity, id: current.nextId, at: now() },
        limit,
      );
      current.nextId += 1;
      listeners.forEach((listener) => listener());
    },
    entries: () => current.entries,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
