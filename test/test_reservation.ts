import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  initial,
  stock,
  options,
  type Sale,
  type Buyer,
  type Action,
} from "../src/domain/reservation/sale.ts";

function run(method: Sale["method"], winner: Buyer, ...events: Action[]) {
  return events.reduce<Sale>((sale, event) => advance(sale, event, winner), {
    method,
    history: [],
  });
}
test("即時確保は到着順、抽選は締切後の当選者が購入権を持つ", () => {
  for (const method of ["instant", "draw"] as const) {
    const sale = run(method, "B", "apply", "allocate", "resend", "success");
    assert.deepEqual(stock(sale.history[0] ?? initial), { confirmed: 99, held: 0, available: 1 });
    const buyer = method === "instant" ? "A" : "B";
    assert.equal(sale.history[1]?.[buyer], "決済待ち");
    assert.equal(sale.history[2]?.[buyer], "決済待ち");
    assert.equal(sale.history[3]?.[buyer], "購入確定");
    assert.throws(() => advance(sale, "success", "A"));
  }
});
test("期限後の通知は次の購入者の確定を変更せず、明示的な失敗とは区別する", () => {
  const sale = run("instant", "A", "apply", "allocate", "expire", "reassign", "success", "late");
  assert.equal(sale.history.at(-1)?.A, "返金要確認");
  assert.equal(sale.history.at(-1)?.B, "購入確定");
  assert.throws(() => advance(sale, "late", "B"));
  const failed = run("instant", "A", "apply", "allocate", "failure");
  assert.throws(() => advance(failed, "late", "A"));
  assert.equal(stock(failed.history.at(-1) ?? initial).available, 1);
});
test("再送を挟んでも全経路で確定と確保の合計が100以下", () => {
  function check(sale: Sale) {
    const current = sale.history.at(-1) ?? initial;
    const inventory = stock(current);
    assert.ok(inventory.available >= 0);
    for (const action of options(current)) {
      const next = advance(sale, action, "B");
      if (action === "resend") assert.deepEqual(stock(next.history.at(-1) ?? initial), inventory);
      else check(next);
    }
  }
  check({ method: "draw", history: [] });
});
