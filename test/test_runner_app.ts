import assert from "node:assert/strict";
import type { Hono } from "hono";
import { test } from "node:test";
import { emulatorStatusSchema } from "../src/domain/emulatorStatus.ts";
import { runnerHealthSchema } from "../src/domain/runnerHealth.ts";
import type { EmulatorHealth } from "../src/emulator/health.ts";
import { applyResultSchema } from "../src/domain/orders/applyResult.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import { runHistorySchema, runRecordSchema } from "../src/domain/orders/runRecord.ts";
import { FAN_OUT_DESIGN, ORDERS_TOPIC, SHIPPING_QUEUE } from "./design_fixtures.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";

const appWithEmulator = (health: EmulatorHealth) =>
  createRunnerApp({
    privateNetwork: createMemoryPrivateNetwork(),
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => health,
    gateway: createMemoryGateway(),
    now: () => new Date("2026-12-04T00:00:00.000Z"),
    worldBoss: worldBossDependencies(),
  });

const postTo = (app: Hono, path: string, body: string) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body });

const postJson = (path: string, body: string) =>
  postTo(appWithEmulator({ reachable: true }), path, body);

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

test("入力と受信の API は記録を返し、GET /api/runs は実行順に並べて返す", async () => {
  const app = appWithEmulator({ reachable: true });
  const input = { design: FAN_OUT_DESIGN, nodeId: ORDERS_TOPIC.id, payload: '{"orderId":"A"}' };
  const receive = { design: FAN_OUT_DESIGN, nodeId: SHIPPING_QUEUE.id };

  const inputResponse = await postTo(app, "/api/runs/input", JSON.stringify(input));
  const receiveResponse = await postTo(app, "/api/runs/receive", JSON.stringify(receive));
  const history = runHistorySchema.parse(await (await app.request("/api/runs")).json());

  const inputRecord = runRecordSchema.parse(await inputResponse.json());
  const receiveRecord = runRecordSchema.parse(await receiveResponse.json());
  assert.equal(inputRecord.outcome.status, "accepted");
  assert.equal(receiveRecord.outcome.status, "received");
  assert.deepEqual(history, [inputRecord, receiveRecord]);
  assert.equal(inputRecord.at, "2026-12-04T00:00:00.000Z");
});

test("実行の API は、対象にできない依頼を 400 で拒否し、記録を作らない", async () => {
  const app = appWithEmulator({ reachable: true });
  const rejected: [string, unknown][] = [
    ["/api/runs/input", { design: FAN_OUT_DESIGN, nodeId: "gone0001", payload: "x" }],
    ["/api/runs/input", { design: FAN_OUT_DESIGN, nodeId: ORDERS_TOPIC.id, payload: "" }],
    ["/api/runs/input", { design: FAN_OUT_DESIGN, nodeId: ORDERS_TOPIC.id }],
    ["/api/runs/input", { nodeId: ORDERS_TOPIC.id, payload: "x" }],
    ["/api/runs/receive", { design: FAN_OUT_DESIGN, nodeId: "gone0001" }],
    ["/api/runs/receive", { design: FAN_OUT_DESIGN, nodeId: ORDERS_TOPIC.id }],
    ["/api/runs/receive", null],
  ];

  for (const [path, body] of rejected) {
    const response = await postTo(app, path, JSON.stringify(body));
    assert.equal(response.status, 400, `${path} ${JSON.stringify(body)}`);
  }
  assert.deepEqual(await (await app.request("/api/runs")).json(), []);
});
