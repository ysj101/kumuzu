import { evaluated, presentProgress, summarize } from "../src/domain/progress.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSESSMENT_LABEL, type Assessment } from "../src/domain/assessment.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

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

test("共通パネルは状態と要件名を一行で示し、次の操作を常に示し、根拠は開いたときに見せる", async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
  try {
    const { AssessmentPanel } = await server.ssrLoadModule("/src/web/AssessmentPanel.tsx");
    const assessments: Assessment[] = [
      { id: "passed", title: "基本要件", status: "achieved", reason: "本文が一致" },
      {
        id: "failed",
        title: "追加要件",
        status: "unmet",
        reason: "別の本文",
        nextAction: "再送する",
      },
      { id: "waiting", title: "受信", status: "unobserved", reason: "観測なし" },
      { id: "notes", title: "自由記述", status: "out-of-scope", reason: "期待出力がない" },
    ];
    const html = renderToStaticMarkup(
      createElement(AssessmentPanel, {
        progress: evaluated(
          { attemptId: "a", evaluatedFor: "x", requirements: assessments },
          { text: "再送する" },
        ),
      }),
    );
    for (const item of assessments) {
      const summary = `${ASSESSMENT_LABEL[item.status]}</span><span class="assessment-title">${item.title}</span></summary>`;
      assert.ok(html.includes(summary));
      assert.ok(html.includes(`${summary}<p>${item.reason}</p>`));
      assert.ok(html.includes(`data-assessment-status="${item.status}"`));
    }
    assert.ok(html.split("<details>")[0]?.includes("1 / 3 達成</h3><p>再送する"));
    assert.ok(!html.includes("<details open"));
    assert.ok(html.includes(`aria-live="polite"`));
    assert.ok(html.includes(`aria-atomic="true"`));
  } finally {
    await server.close();
  }
});

test("対象外だけでは成功せず、変更前と処理中は現在の集計を持たない", () => {
  const requirements: Assessment[] = [
    { id: "a", title: "追加", reason: "未対応", status: "out-of-scope" },
  ];
  assert.deepEqual(summarize(requirements), { achieved: 0, total: 0, complete: false });
  const result = { attemptId: "1", evaluatedFor: "old", requirements };
  const stale = presentProgress(evaluated(result, null, "new"));
  assert.equal(stale.state, "stale");
  assert.equal(stale.previous, result);
  assert.ok(!("summary" in stale));
  assert.ok(
    !("summary" in presentProgress({ state: "pending", attemptId: "2", message: "確認中" })),
  );
});
