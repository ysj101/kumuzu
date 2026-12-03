import assert from "node:assert/strict";
import { test } from "node:test";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import { createRunnerApp } from "../src/runner/app.ts";

test("GET /api/health は疎通確認の応答を返す", async () => {
  const response = await createRunnerApp().request("/api/health");

  assert.equal(response.status, 200);
  assert.deepEqual(runnerHealthSchema.parse(await response.json()), { status: "ok" });
});

test("未定義のパスは 404 を返す", async () => {
  const response = await createRunnerApp().request("/api/unknown");

  assert.equal(response.status, 404);
});
