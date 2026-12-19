import assert from "node:assert/strict";
import { test } from "node:test";
import type { Design } from "../src/domain/orders/design.ts";
import { isSameConfiguration, snapshotDesign } from "../src/domain/orders/designSnapshot.ts";
import type { RunRecord } from "../src/domain/orders/runRecord.ts";
import type { MessagingGateway } from "../src/runner/messagingGateway.ts";
import {
  executeInput,
  executeReceive,
  type RunDependencies,
} from "../src/runner/orders/runs/executeRun.ts";
import { createRunHistory } from "../src/runner/orders/runs/runHistory.ts";
import {
  AUDIT_QUEUE,
  FAN_OUT_DESIGN,
  nodeOf,
  ORDERS_TOPIC,
  SHIPPING_QUEUE,
} from "./design_fixtures.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { UNREACHABLE_GATEWAY } from "./unreachable_gateway.ts";

const ORDER_A = '{"orderId":"A"}';
const DIRECT_DESIGN: Design = { nodes: [SHIPPING_QUEUE], connections: [] };

const dependenciesWith = (gateway: MessagingGateway): RunDependencies => ({
  gateway,
  history: createRunHistory(() => new Date("2026-12-04T00:00:00.000Z")),
});

const payloadsOf = (record: RunRecord): string[] => {
  assert.equal(record.kind, "receive");
  assert.equal(record.outcome.status, "received");
  return record.outcome.messages.map((message) => message.payload);
};

test("キューへの送信は、受け付けられた事実と、その時点の構成を記録する", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());

  const record = await executeInput(dependencies, DIRECT_DESIGN, SHIPPING_QUEUE, ORDER_A);

  assert.equal(record.operation, "sendMessage");
  assert.equal(record.payload, ORDER_A);
  assert.equal(record.outcome.status, "accepted");
  assert.deepEqual(record.target, {
    nodeId: "queue001",
    kind: "sqsQueue",
    label: "shipping",
    resourceName: "kumuzu-shipping-queue001",
  });
  assert.deepEqual(record.configuration, snapshotDesign(DIRECT_DESIGN));
  assert.deepEqual(dependencies.history.list(), [record]);
});

test("発行の直後の履歴には受け付けの記録しか無く、下流の受信は調べたキューにだけ現れる", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());

  const published = await executeInput(dependencies, FAN_OUT_DESIGN, ORDERS_TOPIC, ORDER_A);
  const historyBeforeObserving = dependencies.history.list();
  const shipping = await executeReceive(dependencies, FAN_OUT_DESIGN, SHIPPING_QUEUE);

  assert.equal(published.operation, "publish");
  assert.deepEqual(
    historyBeforeObserving.map((record) => [record.kind, record.outcome.status]),
    [["input", "accepted"]],
  );
  assert.deepEqual(payloadsOf(shipping), [ORDER_A]);
  assert.deepEqual(
    dependencies.history.list().map((record) => record.target.nodeId),
    [ORDERS_TOPIC.id, SHIPPING_QUEUE.id],
  );
});

test("トピック経由で届いたメッセージは、発行時の ID と結び付く", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());

  const published = await executeInput(dependencies, FAN_OUT_DESIGN, ORDERS_TOPIC, ORDER_A);
  const audit = await executeReceive(dependencies, FAN_OUT_DESIGN, AUDIT_QUEUE);

  assert.equal(published.outcome.status, "accepted");
  assert.equal(audit.outcome.status, "received");
  assert.equal(audit.outcome.messages[0]?.deliveredBy?.connectionId, "conn0002");
  assert.equal(
    audit.outcome.messages[0]?.deliveredBy?.publishedMessageId,
    published.outcome.messageId,
  );
});

test("受信はキューから取り除く操作として記録され、もう一度調べると空になる", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());
  await executeInput(dependencies, DIRECT_DESIGN, SHIPPING_QUEUE, ORDER_A);

  const first = await executeReceive(dependencies, DIRECT_DESIGN, SHIPPING_QUEUE);
  const second = await executeReceive(dependencies, DIRECT_DESIGN, SHIPPING_QUEUE);

  assert.equal(first.outcome.status === "received" && first.outcome.effect, "removedFromQueue");
  assert.deepEqual(payloadsOf(first), [ORDER_A]);
  assert.deepEqual(payloadsOf(second), []);
});

test("同じ名前の 2 個のキューは、片方への入力がもう片方に現れない", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());
  const first = nodeOf("queue00a", "sqsQueue", "orders");
  const second = nodeOf("queue00b", "sqsQueue", "orders");
  const design: Design = { nodes: [first, second], connections: [] };

  await executeInput(dependencies, design, first, ORDER_A);

  assert.deepEqual(payloadsOf(await executeReceive(dependencies, design, second)), []);
  assert.deepEqual(payloadsOf(await executeReceive(dependencies, design, first)), [ORDER_A]);
});

test("構成を変えて再送すると、各記録はそれぞれの時点の構成に対応付き、変更後の経路で届く", async () => {
  const dependencies = dependenciesWith(createMemoryGateway());
  const shippingOnly: Design = {
    ...FAN_OUT_DESIGN,
    connections: FAN_OUT_DESIGN.connections.slice(0, 1),
  };

  const before = await executeInput(dependencies, shippingOnly, ORDERS_TOPIC, "before");
  const auditBefore = await executeReceive(dependencies, shippingOnly, AUDIT_QUEUE);
  const after = await executeInput(dependencies, FAN_OUT_DESIGN, ORDERS_TOPIC, "after");
  const auditAfter = await executeReceive(dependencies, FAN_OUT_DESIGN, AUDIT_QUEUE);

  assert.deepEqual(before.configuration, snapshotDesign(shippingOnly));
  assert.deepEqual(after.configuration, snapshotDesign(FAN_OUT_DESIGN));
  assert.equal(isSameConfiguration(before.configuration, after.configuration), false);
  assert.deepEqual(payloadsOf(auditBefore), []);
  assert.deepEqual(payloadsOf(auditAfter), ["after"]);
  assert.deepEqual(dependencies.history.list()[0], before);
});

test("エミュレーターに届かないときの入力と受信は失敗として記録され、成功の記録は作られない", async () => {
  const dependencies = dependenciesWith(UNREACHABLE_GATEWAY);

  const input = await executeInput(dependencies, FAN_OUT_DESIGN, ORDERS_TOPIC, ORDER_A);
  const receive = await executeReceive(dependencies, FAN_OUT_DESIGN, SHIPPING_QUEUE);

  assert.equal(input.outcome.status, "failed");
  assert.match(
    input.outcome.status === "failed" ? input.outcome.reason : "",
    /pnpm emulator:start/,
  );
  assert.equal(receive.outcome.status, "failed");
  assert.deepEqual(
    dependencies.history.list().map((record) => record.outcome.status),
    ["failed", "failed"],
  );
});

test("構成の一部を反映できないときは送らず、失敗として記録する", async () => {
  const memory = createMemoryGateway();
  const accepted: string[] = [];
  const dependencies = dependenciesWith({
    ...memory,
    subscribe: async () => {
      throw new Error("購読に失敗");
    },
    publish: async (topicArn, message) => {
      accepted.push(message);
      return memory.publish(topicArn, message);
    },
  });

  const record = await executeInput(dependencies, FAN_OUT_DESIGN, ORDERS_TOPIC, ORDER_A);

  assert.deepEqual(record.outcome, {
    status: "failed",
    reason: "構成を反映できていないため実行しませんでした: 購読に失敗",
  });
  assert.deepEqual(accepted, []);
});

test("送信そのものが失敗したら、その理由を記録する", async () => {
  const dependencies = dependenciesWith({
    ...createMemoryGateway(),
    sendMessage: async () => {
      throw new Error("送信を拒否されました");
    },
  });

  const record = await executeInput(dependencies, DIRECT_DESIGN, SHIPPING_QUEUE, ORDER_A);

  assert.deepEqual(record.outcome, { status: "failed", reason: "送信を拒否されました" });
});

test("構成の一部を反映できないときは受信せず、メッセージをキューに残す", async () => {
  const memory = createMemoryGateway();
  await executeInput(dependenciesWith(memory), FAN_OUT_DESIGN, ORDERS_TOPIC, ORDER_A);
  const dependencies = dependenciesWith({
    ...memory,
    subscribe: async () => {
      throw new Error("購読に失敗");
    },
  });

  const record = await executeReceive(dependencies, FAN_OUT_DESIGN, SHIPPING_QUEUE);
  const stillQueued = await executeReceive(
    dependenciesWith(memory),
    FAN_OUT_DESIGN,
    SHIPPING_QUEUE,
  );

  assert.equal(record.outcome.status, "failed");
  assert.deepEqual(payloadsOf(stillQueued), [ORDER_A]);
});
