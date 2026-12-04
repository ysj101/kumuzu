import assert from "node:assert/strict";
import { test } from "node:test";
import { emulatorStatusSchema } from "../src/domain/emulatorStatus.ts";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import type { EmulatorHealth } from "../src/emulator/health.ts";
import { applyResultSchema } from "../src/domain/applyResult.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { FAN_OUT_DESIGN } from "./design_fixtures.ts";
import { createMemoryGateway } from "./memory_gateway.ts";

const appWithEmulator = (health: EmulatorHealth) =>
  createRunnerApp({ checkEmulatorHealth: async () => health, gateway: createMemoryGateway() });

const postJson = (path: string, body: string) =>
  appWithEmulator({ reachable: true }).request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });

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

test("POST /api/design/apply は要素ごとの状態を返す", async () => {
  const response = await postJson("/api/design/apply", JSON.stringify(FAN_OUT_DESIGN));

  const result = applyResultSchema.parse(await response.json());
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(result.nodes).sort(), ["queue001", "queue002", "topic001"]);
  assert.deepEqual(Object.keys(result.connections).sort(), ["conn0001", "conn0002"]);
});

test("POST /api/design/apply は構成として読めない入力を 400 で拒否する", async () => {
  const invalidBodies = [
    "",
    "not json",
    "null",
    "{}",
    JSON.stringify({ nodes: [{}], connections: [] }),
  ];

  for (const body of invalidBodies) {
    const response = await postJson("/api/design/apply", body);
    assert.equal(response.status, 400, body);
  }
});
