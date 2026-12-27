import { test } from "node:test";
import assert from "node:assert/strict";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { readEmulatorClientConfig } from "../../src/runner/emulatorConnection.ts";
import { reservationRoutes } from "../../src/runner/reservation/routes.ts";
import { saleSchema, type Action } from "../../src/domain/reservation/sale.ts";

test("予約の競合では1操作だけを保存し、応答を失った操作の再試行で二重確定しない", async () => {
  const files = emulatorFiles(process.cwd());
  const app = reservationRoutes(
    async () => new DynamoDBClient(await readEmulatorClientConfig(files)),
  );
  const id = crypto.randomUUID();
  const send = (version: number, action: Action) =>
    app.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version, action, id, method: "instant" }),
    });
  assert.equal((await send(0, "apply")).status, 200);
  assert.equal((await send(1, "allocate")).status, 200);
  const results = await Promise.all([send(2, "success"), send(2, "expire")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = results.find((r) => r.ok);
  assert.ok(winner);
  const sale = saleSchema.parse(await winner.json());
  const event = sale.history.at(-1);
  assert.ok(event);
  assert.deepEqual(await (await send(2, event.action)).json(), sale);
  assert.equal(sale.history.length, 3);
});
import { reservationContract } from "../reservation_contract.ts";
reservationContract(
  async () => new DynamoDBClient(await readEmulatorClientConfig(emulatorFiles(process.cwd()))),
);
