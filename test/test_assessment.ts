import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSESSMENT_LABEL, type Assessment } from "../src/domain/assessment.ts";

test("達成・未達成・未確認・評価対象外を異なる文字で表示する", () => {
  assert.deepEqual(Object.values(ASSESSMENT_LABEL), ["達成", "未達成", "未確認", "評価対象外"]);
  const passed: Assessment = {
    id: "example",
    title: "受信",
    status: "achieved",
    reason: "IDと本文が一致",
  };
  const failed: Assessment = {
    ...passed,
    status: "unmet",
    reason: "本文が不一致",
    nextAction: "再送する",
  };
  assert.equal(ASSESSMENT_LABEL[passed.status], "達成");
  assert.equal(ASSESSMENT_LABEL[failed.status], "未達成");
  assert.equal(failed.nextAction, "再送する");
});
