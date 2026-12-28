import assert from "node:assert/strict";
import { test } from "node:test";
import { receivedSummary } from "../src/web/orders/runs/messageSummary.ts";

test("受信件数と先頭の注文だけを表示し、任意の項目と長いIDは伏せる", () => {
  assert.equal(receivedSummary([]), "0件");
  assert.equal(
    receivedSummary([
      {
        payload: JSON.stringify({
          orderId: "A-002",
          item: "マグカップ",
          quantity: 1,
          memo: "private",
        }),
      },
      { payload: '{"orderId":"A-001"}' },
    ]),
    '2件 {"orderId":"A-002","item":"マグカップ","quantity":1} …',
  );
  assert.equal(receivedSummary([{ payload: "注文" }]), "1件 6 B");
  assert.equal(
    receivedSummary([{ payload: JSON.stringify({ orderId: "x".repeat(60), quantity: 2 }) }]),
    '1件 {"quantity":2}',
  );
});
