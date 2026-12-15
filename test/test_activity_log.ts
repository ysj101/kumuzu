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

const call = (
  id: number,
  overrides: Partial<Extract<AwsActivityEntry, { kind: "call" }>> = {},
): AwsActivityEntry => ({
  kind: "call",
  service: "sqs",
  operation: "ReceiveMessage",
  target: "shipping",
  outcome: { kind: "answered", statusCode: 200, errorCode: null, detail: "0 件" },
  durationMs: id,
  count: 1,
  id,
  at: id * 100,
  ...overrides,
});

test("同じ呼び出しが同じ結果で続いたら、前の行の回数を増やし、時刻と所要時間を新しくする", () => {
  const merged = [2, 3, 4].reduce(
    (entries, id) => appendActivity(entries, call(id), 10),
    appendActivity([], call(1), 10),
  );
  assert.deepEqual(merged, [{ ...call(1), count: 4, at: 400, durationMs: 4 }]);
});

test("呼び出しか結果が一つでも違えば、新しい行にする", () => {
  const different: Partial<Extract<AwsActivityEntry, { kind: "call" }>>[] = [
    { service: "sns" },
    { operation: "SendMessage" },
    { operation: null },
    { target: "audit" },
    { target: null },
    { outcome: { kind: "answered", statusCode: 200, errorCode: null, detail: "1 件" } },
    {
      outcome: { kind: "answered", statusCode: 400, errorCode: "QueueDoesNotExist", detail: null },
    },
    { outcome: { kind: "unanswered", reason: "依頼を取り消しました" } },
  ];
  different.forEach((overrides) => {
    const appended = appendActivity([call(1)], call(2, overrides), 10);
    assert.deepEqual(idsOf(appended), [1, 2], JSON.stringify(overrides));
  });
});

test("起動の流れの行はまとめず、あいだに挟まった呼び出しは別の行にする", () => {
  const lifecycle = entry(2);
  const appended = [lifecycle, entry(3), call(4), call(5)].reduce(
    (entries, next) => appendActivity(entries, next, 10),
    appendActivity([], call(1), 10),
  );
  assert.deepEqual(
    appended.map((each) => (each.kind === "call" ? `call×${each.count}` : each.kind)),
    ["call×1", "lifecycle", "lifecycle", "call×2"],
  );
});

test("上限に達していても、まとめた行は捨てない", () => {
  assert.deepEqual(
    appendActivity([entry(1), call(2)], call(3), 2).map(({ id }) => id),
    [1, 2],
  );
});
