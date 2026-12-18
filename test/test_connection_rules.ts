import assert from "node:assert/strict";
import { test } from "node:test";
import { isAlreadyConnected, judgeConnection } from "../src/domain/orders/connectionRules.ts";
import { EMPTY_DESIGN, type Design } from "../src/domain/orders/design.ts";
import {
  AUDIT_QUEUE,
  FAN_OUT_DESIGN,
  nodeOf,
  ORDERS_TOPIC,
  SHIPPING_QUEUE,
} from "./design_fixtures.ts";

const SECOND_TOPIC = nodeOf("topic002", "snsTopic", "alerts");
const ALL_NODES: Design = {
  nodes: [ORDERS_TOPIC, SECOND_TOPIC, SHIPPING_QUEUE, AUDIT_QUEUE],
  connections: [],
};

test("トピックからキューへの接続は購読として読める", () => {
  assert.deepEqual(judgeConnection(ALL_NODES, ORDERS_TOPIC.id, SHIPPING_QUEUE.id), {
    allowed: true,
    meaning: "「orders」で発行されたメッセージを、「shipping」で購読する",
  });
});

test("名前の無いノードも接続の意味の文に現れる", () => {
  const design: Design = {
    nodes: [nodeOf("topic001", "snsTopic", " "), nodeOf("queue001", "sqsQueue", "")],
    connections: [],
  };

  assert.deepEqual(judgeConnection(design, "topic001", "queue001"), {
    allowed: true,
    meaning: "「名前なし」で発行されたメッセージを、「名前なし」で購読する",
  });
});

test("実行できない組み合わせは、種別ごとの理由を返す", () => {
  const refused: [string, string, RegExp][] = [
    [SHIPPING_QUEUE.id, AUDIT_QUEUE.id, /別のキューへ自分から送りません/],
    [SHIPPING_QUEUE.id, ORDERS_TOPIC.id, /トピックへ自動で転送する仕組みはありません/],
    [ORDERS_TOPIC.id, SECOND_TOPIC.id, /別のトピックを購読できません/],
  ];

  refused.forEach(([sourceNodeId, targetNodeId, reason]) => {
    const judgement = judgeConnection(ALL_NODES, sourceNodeId, targetNodeId);
    assert.equal(judgement.allowed, false);
    assert.match(judgement.allowed ? "" : judgement.reason, reason);
  });
});

test("自分自身への接続は、種別の理由より先に拒否する", () => {
  [ORDERS_TOPIC.id, SHIPPING_QUEUE.id].forEach((nodeId) => {
    assert.deepEqual(judgeConnection(ALL_NODES, nodeId, nodeId), {
      allowed: false,
      reason: "同じ要素どうしは接続できません",
    });
  });
});

test("図に無いノードとの接続は拒否する", () => {
  const missing = { allowed: false, reason: "始点または終点が図にありません" };

  assert.deepEqual(judgeConnection(ALL_NODES, "gone0001", SHIPPING_QUEUE.id), missing);
  assert.deepEqual(judgeConnection(ALL_NODES, ORDERS_TOPIC.id, "gone0001"), missing);
  assert.deepEqual(judgeConnection(EMPTY_DESIGN, "", ""), missing);
});

test("isAlreadyConnected は向きまで一致する接続だけを見つける", () => {
  assert.equal(isAlreadyConnected(FAN_OUT_DESIGN, ORDERS_TOPIC.id, SHIPPING_QUEUE.id), true);
  assert.equal(isAlreadyConnected(FAN_OUT_DESIGN, SHIPPING_QUEUE.id, ORDERS_TOPIC.id), false);
  assert.equal(isAlreadyConnected(EMPTY_DESIGN, ORDERS_TOPIC.id, SHIPPING_QUEUE.id), false);
});

test("isAlreadyConnected は始点が同じでも終点の違う接続を数えない", () => {
  const shippingOnly: Design = {
    ...FAN_OUT_DESIGN,
    connections: FAN_OUT_DESIGN.connections.slice(0, 1),
  };

  assert.equal(isAlreadyConnected(shippingOnly, ORDERS_TOPIC.id, AUDIT_QUEUE.id), false);
  assert.equal(isAlreadyConnected(shippingOnly, AUDIT_QUEUE.id, SHIPPING_QUEUE.id), false);
});
