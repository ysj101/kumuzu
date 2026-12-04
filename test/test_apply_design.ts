import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import type { ApplyResult } from "../src/domain/applyResult.ts";
import { EMPTY_DESIGN, type Design } from "../src/domain/design.ts";
import { EmulatorUnreachableError } from "../src/runner/emulatorUnreachableError.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";
import { applyDesign } from "../src/runner/provisioning/applyDesign.ts";
import {
  AUDIT_QUEUE,
  FAN_OUT_DESIGN,
  nodeOf,
  ORDERS_TOPIC,
  SHIPPING_QUEUE,
} from "./design_fixtures.ts";
import { createMemoryGateway } from "./memory_gateway.ts";

const notificationSchema = z.object({ Message: z.string() });

const statusesOf = (states: ApplyResult["nodes"] | ApplyResult["connections"]) =>
  Object.fromEntries(Object.entries(states).map(([id, state]) => [id, state.status]));

const arnOf = (result: ApplyResult, nodeId: string): string => {
  const state = result.nodes[nodeId];
  assert.equal(state?.status, "available");
  return state.resourceArn;
};

const queueUrlOf = (gateway: MessagingGateway, result: ApplyResult, nodeId: string) => {
  const state = result.nodes[nodeId];
  assert.equal(state?.status, "available");
  return gateway.ensureQueue(state.resourceName).then((queue) => queue.queueUrl);
};

const deliveredTo = async (gateway: MessagingGateway, result: ApplyResult, nodeId: string) =>
  (await gateway.receiveAndDelete(await queueUrlOf(gateway, result, nodeId))).map(
    (received) => notificationSchema.parse(JSON.parse(received.body)).Message,
  );

const failingWhen = (
  gateway: MessagingGateway,
  overrides: Partial<MessagingGateway>,
): MessagingGateway => ({ ...gateway, ...overrides });

test("配信の構成を反映すると全要素が利用可能になり、発行が両方のキューに届く", async () => {
  const gateway = createMemoryGateway();

  const result = await applyDesign(gateway, FAN_OUT_DESIGN);
  await gateway.publish(arnOf(result, ORDERS_TOPIC.id), "order-A");

  assert.deepEqual(statusesOf(result.nodes), {
    topic001: "available",
    queue001: "available",
    queue002: "available",
  });
  assert.deepEqual(statusesOf(result.connections), {
    conn0001: "available",
    conn0002: "available",
  });
  assert.deepEqual(result.nodes[SHIPPING_QUEUE.id], {
    status: "available",
    resourceName: "kumuzu-shipping-queue001",
    resourceArn: "arn:aws:sqs:us-east-1:000000000000:kumuzu-shipping-queue001",
  });
  assert.deepEqual(await deliveredTo(gateway, result, SHIPPING_QUEUE.id), ["order-A"]);
  assert.deepEqual(await deliveredTo(gateway, result, AUDIT_QUEUE.id), ["order-A"]);
});

test("同じ構成を繰り返し反映しても、結果は同じで購読は増えない", async () => {
  const gateway = createMemoryGateway();

  const first = await applyDesign(gateway, FAN_OUT_DESIGN);
  const second = await applyDesign(gateway, FAN_OUT_DESIGN);
  await gateway.publish(arnOf(second, ORDERS_TOPIC.id), "once");

  assert.deepEqual(second, first);
  assert.equal((await gateway.listSubscriptions(arnOf(second, ORDERS_TOPIC.id))).length, 2);
  assert.deepEqual(await deliveredTo(gateway, second, SHIPPING_QUEUE.id), ["once"]);
});

test("接続を外して反映し直すと、その経路では届かなくなる", async () => {
  const gateway = createMemoryGateway();
  await applyDesign(gateway, FAN_OUT_DESIGN);
  const shippingOnly: Design = {
    ...FAN_OUT_DESIGN,
    connections: FAN_OUT_DESIGN.connections.slice(0, 1),
  };

  const result = await applyDesign(gateway, shippingOnly);
  await gateway.publish(arnOf(result, ORDERS_TOPIC.id), "after-change");

  assert.deepEqual(statusesOf(result.connections), { conn0001: "available" });
  assert.deepEqual(await deliveredTo(gateway, result, SHIPPING_QUEUE.id), ["after-change"]);
  assert.deepEqual(await deliveredTo(gateway, result, AUDIT_QUEUE.id), []);
});

test("同じ名前のキューを 2 個置くと別のリソースになり、入力が混ざらない", async () => {
  const gateway = createMemoryGateway();
  const design: Design = {
    nodes: [nodeOf("queue00a", "sqsQueue", "orders"), nodeOf("queue00b", "sqsQueue", "orders")],
    connections: [],
  };

  const result = await applyDesign(gateway, design);
  await gateway.sendMessage(await queueUrlOf(gateway, result, "queue00a"), "only-a");

  assert.notEqual(arnOf(result, "queue00a"), arnOf(result, "queue00b"));
  assert.deepEqual(
    await gateway.receiveAndDelete(await queueUrlOf(gateway, result, "queue00b")),
    [],
  );
  assert.equal(
    (await gateway.receiveAndDelete(await queueUrlOf(gateway, result, "queue00a"))).length,
    1,
  );
});

test("1 つのノードの作成が失敗しても、他の要素は反映され、失敗箇所が区別できる", async () => {
  const memory = createMemoryGateway();
  const gateway = failingWhen(memory, {
    ensureQueue: async (queueName) => {
      if (queueName.includes("audit")) {
        throw new Error("監査キューを作成できません");
      }
      return memory.ensureQueue(queueName);
    },
  });

  const result = await applyDesign(gateway, FAN_OUT_DESIGN);
  await gateway.publish(arnOf(result, ORDERS_TOPIC.id), "partial");

  assert.deepEqual(result.nodes[AUDIT_QUEUE.id], {
    status: "failed",
    reason: "監査キューを作成できません",
  });
  assert.deepEqual(result.connections["conn0002"], {
    status: "failed",
    reason: "「audit」を利用できないため、接続を反映できません",
  });
  assert.equal(result.nodes[SHIPPING_QUEUE.id]?.status, "available");
  assert.equal(result.connections["conn0001"]?.status, "available");
  assert.deepEqual(await deliveredTo(gateway, result, SHIPPING_QUEUE.id), ["partial"]);
});

test("失敗した要素は、原因が解消したあとの再反映で利用可能になる", async () => {
  const memory = createMemoryGateway();
  const broken = failingWhen(memory, {
    subscribe: async () => {
      throw new Error("購読に失敗");
    },
  });

  const failed = await applyDesign(broken, FAN_OUT_DESIGN);
  const retried = await applyDesign(memory, FAN_OUT_DESIGN);

  assert.deepEqual(statusesOf(failed.connections), { conn0001: "failed", conn0002: "failed" });
  assert.deepEqual(statusesOf(failed.nodes), statusesOf(retried.nodes));
  assert.deepEqual(statusesOf(retried.connections), {
    conn0001: "available",
    conn0002: "available",
  });
});

test("キューポリシーを設定できないキューへの接続は失敗とし、購読しない", async () => {
  const memory = createMemoryGateway();
  const gateway = failingWhen(memory, {
    allowTopicsToSend: async (queue, topicArns) => {
      if (queue.queueArn.includes("audit")) {
        throw new Error("拒否されました");
      }
      return memory.allowTopicsToSend(queue, topicArns);
    },
  });

  const result = await applyDesign(gateway, FAN_OUT_DESIGN);

  assert.deepEqual(result.connections["conn0002"], {
    status: "failed",
    reason: "キューポリシーを設定できませんでした: 拒否されました",
  });
  assert.equal(result.connections["conn0001"]?.status, "available");
  assert.equal((await memory.listSubscriptions(arnOf(result, ORDERS_TOPIC.id))).length, 1);
});

test("外した接続の購読を解除できないときは、トピックを失敗として示す", async () => {
  const memory = createMemoryGateway();
  await applyDesign(memory, FAN_OUT_DESIGN);
  const gateway = failingWhen(memory, {
    unsubscribe: async () => {
      throw new Error("解除に失敗");
    },
  });

  const result = await applyDesign(gateway, { ...FAN_OUT_DESIGN, connections: [] });

  assert.deepEqual(result.nodes[ORDERS_TOPIC.id], {
    status: "failed",
    reason: "外した接続の購読を解除できませんでした: 解除に失敗",
  });
  assert.equal(result.nodes[SHIPPING_QUEUE.id]?.status, "available");
});

test("実行できない接続は理由つきの失敗になり、両端のノードは利用可能のまま", async () => {
  const design: Design = {
    nodes: [SHIPPING_QUEUE, AUDIT_QUEUE],
    connections: [
      { id: "conn0009", sourceNodeId: SHIPPING_QUEUE.id, targetNodeId: AUDIT_QUEUE.id },
    ],
  };

  const result = await applyDesign(createMemoryGateway(), design);

  assert.equal(result.connections["conn0009"]?.status, "failed");
  assert.deepEqual(statusesOf(result.nodes), { queue001: "available", queue002: "available" });
});

test("エミュレーターに届かないときは全要素が失敗になり、利用可能の表示を作らない", async () => {
  const unreachable = async (): Promise<never> => {
    throw new EmulatorUnreachableError("起動していません");
  };
  const gateway: MessagingGateway = {
    ensureQueue: unreachable,
    ensureTopic: unreachable,
    allowTopicsToSend: unreachable,
    subscribe: unreachable,
    listSubscriptions: unreachable,
    unsubscribe: unreachable,
    sendMessage: unreachable,
    publish: unreachable,
    receiveAndDelete: unreachable,
  };

  const result = await applyDesign(gateway, FAN_OUT_DESIGN);

  const states = [...Object.values(result.nodes), ...Object.values(result.connections)];
  assert.equal(states.length, 5);
  states.forEach((state) => assert.equal(state.status, "failed"));
  Object.values(result.nodes).forEach((state) => {
    assert.match(state.status === "failed" ? state.reason : "", /pnpm emulator:start/);
  });
});

test("空の構成の反映結果は空になる", async () => {
  assert.deepEqual(await applyDesign(createMemoryGateway(), EMPTY_DESIGN), {
    nodes: {},
    connections: {},
  });
});
