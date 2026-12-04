import assert from "node:assert/strict";
import { test } from "node:test";
import { emulatorStatusSchema } from "../src/domain/emulatorStatus.ts";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import type { EmulatorHealth } from "../src/emulator/health.ts";
import { createRunnerApp } from "../src/runner/app.ts";

const appWithEmulator = (health: EmulatorHealth) =>
  createRunnerApp({ checkEmulatorHealth: async () => health });

test("GET /api/health は疎通確認の応答を返す", async () => {
  const response = await appWithEmulator({ reachable: true }).request("/api/health");

  assert.equal(response.status, 200);
  assert.deepEqual(runnerHealthSchema.parse(await response.json()), { status: "ok" });
});

test("未定義のパスは 404 を返す", async () => {
  const response = await appWithEmulator({ reachable: true }).request("/api/unknown");

  assert.equal(response.status, 404);
});

test("GET /api/emulator は接続できるときに接続先だけを返す", async () => {
  const response = await appWithEmulator({ reachable: true }).request("/api/emulator");

  assert.deepEqual(await response.json(), { reachable: true, endpoint: "https://127.0.0.1:9297" });
});

test("GET /api/emulator は接続できないときに理由と再試行方法を返す", async () => {
  const response = await appWithEmulator({
    reachable: false,
    reason: "接続を拒否されました",
  }).request("/api/emulator");

  assert.deepEqual(emulatorStatusSchema.parse(await response.json()), {
    reachable: false,
    reason: "接続を拒否されました",
    retryCommand: "pnpm emulator:start",
  });
});
