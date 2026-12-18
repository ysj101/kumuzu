import assert from "node:assert/strict";
import { test } from "node:test";
import { createRunHistory } from "../src/runner/orders/runs/runHistory.ts";

test("記録の見出しは、連番の ID と渡された時計の時刻を持つ", () => {
  const times = [new Date("2026-12-04T01:00:00.000Z"), new Date("2026-12-04T01:00:05.000Z")];
  const history = createRunHistory(() => times.shift() ?? new Date(0));

  assert.deepEqual(history.nextRecordHeader(), { id: "1", at: "2026-12-04T01:00:00.000Z" });
  assert.deepEqual(history.nextRecordHeader(), { id: "2", at: "2026-12-04T01:00:05.000Z" });
});

test("履歴は別々の実行部で混ざらず、list の戻り値を書き換えても変わらない", () => {
  const first = createRunHistory(() => new Date(0));
  const second = createRunHistory(() => new Date(0));

  first.nextRecordHeader();
  first.list().length = 5;

  assert.deepEqual(first.list(), []);
  assert.equal(second.nextRecordHeader().id, "1");
});
