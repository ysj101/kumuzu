import assert from "node:assert/strict";
import { test } from "node:test";
import { createActivityLog } from "../src/browserAws/activityLog.ts";
import { appendActivity, type AwsActivityEntry } from "../src/browserAws/awsActivity.ts";

const entry = (id: number): AwsActivityEntry => ({
  kind: "lifecycle",
  text: `行 ${id}`,
  tone: "info",
  id,
  at: id,
});

const idsOf = (entries: readonly AwsActivityEntry[]): number[] => entries.map(({ id }) => id);

test("上限までは足し、上限を超えたら古いものから捨てる", () => {
  const cases: { before: number[]; limit: number; after: number[] }[] = [
    { before: [], limit: 3, after: [1] },
    { before: [1, 2], limit: 3, after: [1, 2, 3] },
    { before: [1, 2, 3], limit: 3, after: [2, 3, 4] },
    { before: [1, 2, 3, 4, 5], limit: 2, after: [5, 6] },
    { before: [1], limit: 1, after: [2] },
    { before: [1, 2], limit: 0, after: [] },
    { before: [1, 2], limit: -1, after: [] },
  ];
  cases.forEach(({ before, limit, after }) => {
    const appended = appendActivity(before.map(entry), entry(before.length + 1), limit);
    assert.deepEqual(idsOf(appended), after, `${before.join(",")} 上限 ${limit}`);
  });
});

test("足しても元の並びは変えない", () => {
  const before = [entry(1)];
  appendActivity(before, entry(2), 1);
  assert.deepEqual(idsOf(before), [1]);
});

test("記録は通し番号と時計の時刻を付け、変わるまで同じ並びを返し、変わったら知らせる", () => {
  const clock = { now: 1000 };
  const log = createActivityLog(() => clock.now, 2);
  const notified = { count: 0 };
  const unsubscribe = log.subscribe(() => {
    notified.count += 1;
  });
  const empty = log.entries();
  assert.equal(log.entries(), empty);

  log.record({ kind: "lifecycle", text: "一", tone: "info" });
  clock.now = 1500;
  log.record({ kind: "lifecycle", text: "二", tone: "ready" });
  clock.now = 2000;
  log.record({ kind: "lifecycle", text: "三", tone: "failed" });
  const recorded = log.entries();

  assert.notEqual(recorded, empty);
  assert.equal(log.entries(), recorded);
  assert.deepEqual(recorded, [
    { kind: "lifecycle", text: "二", tone: "ready", id: 2, at: 1500 },
    { kind: "lifecycle", text: "三", tone: "failed", id: 3, at: 2000 },
  ]);
  assert.equal(notified.count, 3);

  unsubscribe();
  log.record({ kind: "lifecycle", text: "四", tone: "info" });
  assert.equal(notified.count, 3);
});
