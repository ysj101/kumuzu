import assert from "node:assert/strict";
import { test } from "node:test";
import { canReceiveFrom, inputOperationOf } from "../src/domain/orders/nodeOperations.ts";

test("入力の操作はサービス種別で決まる", () => {
  assert.equal(inputOperationOf("sqsQueue"), "sendMessage");
  assert.equal(inputOperationOf("snsTopic"), "publish");
});

test("受信して調べられるのはキューだけ", () => {
  assert.equal(canReceiveFrom("sqsQueue"), true);
  assert.equal(canReceiveFrom("snsTopic"), false);
});
