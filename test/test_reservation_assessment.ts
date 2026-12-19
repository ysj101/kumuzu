import assert from "node:assert/strict";
import { test } from "node:test";
import { assessReservation } from "../src/domain/reservation/assessment.ts";
import type { Buyer, Method, Sale, Snapshot } from "../src/domain/reservation/sale.ts";

// 意図した観測記録を直接用意し、販売処理の実装とは独立に判定を試す。
function fixture(method: Method = "instant", first: Buyer = "A"): Sale {
  const state = (a: Snapshot[Buyer], b: Snapshot[Buyer]): Snapshot =>
    first === "A" ? { A: a, B: b } : { A: b, B: a };
  return {
    method,
    history: [
      { action: "apply", ...state("受付済み", "受付済み"), note: "A → B" },
      { action: "allocate", ...state("決済待ち", "受付済み"), note: "割り当て" },
      { action: "resend", ...state("決済待ち", "受付済み"), note: "同じ申込" },
      { action: "expire", ...state("期限切れ", "受付済み"), note: "15秒経過" },
      { action: "reassign", ...state("期限切れ", "決済待ち"), note: "再割り当て" },
      { action: "success", ...state("期限切れ", "購入確定"), note: "決済成功" },
      { action: "late", ...state("返金要確認", "購入確定"), note: "30秒後" },
    ],
  };
}
function ordinary(method: Method = "instant", first: Buyer = "A"): Sale {
  const sale = fixture(method, first);
  sale.history = sale.history.slice(0, 2);
  sale.history.push({
    action: "success",
    A: first === "A" ? "購入確定" : "売り切れ",
    B: first === "B" ? "購入確定" : "売り切れ",
    note: "通常決済",
  });
  return sale;
}
function assessment(sale: Sale, id: string, ended = false) {
  const result = assessReservation(sale, ended).find((item) => item.id === `reservation-${id}`);
  assert.ok(result);
  assert.ok(result.reason);
  assert.ok(result.nextAction);
  return { ...result, nextAction: result.nextAction };
}

test("#204: 先着A・抽選A/Bの1人だけの割り当てと購入確定を達成とする", () => {
  for (const [method, winner] of [
    ["instant", "A"],
    ["draw", "A"],
    ["draw", "B"],
  ] as const) {
    const sale = ordinary(method, winner);
    assert.equal(assessment(sale, "allocation").status, "achieved");
    const capacity = assessment(sale, "capacity");
    assert.equal(capacity.status, "achieved");
    assert.match(capacity.reason, new RegExp(`${winner}が購入確定`));
  }
});

test("#204: 実行途中は未観測と次の操作、購入確定なしでの終了は未達成", () => {
  const sale: Sale = { method: "instant", history: [] };
  assert.equal(assessment(sale, "allocation").status, "unobserved");
  assert.match(assessment(sale, "capacity").nextAction, /申込/);
  sale.history = fixture().history.slice(0, 2);
  assert.equal(assessment(sale, "capacity").status, "unobserved");
  assert.match(assessment(sale, "capacity").nextAction, /決済成功/);
  assert.equal(assessment(sale, "capacity", true).status, "unmet");
  assert.match(assessment(sale, "capacity", true).reason, /購入確定なし/);
});

test("#204: 先着B・両者確保・受付なしの割り当ては不一致", () => {
  assert.equal(assessment(ordinary("instant", "B"), "allocation").status, "unmet");
  const both = ordinary();
  const allocation = both.history[1];
  assert.ok(allocation);
  allocation.B = "決済待ち";
  assert.equal(assessment(both, "allocation").status, "unmet");
  const noApply = ordinary();
  noApply.history.shift();
  assert.equal(assessment(noApply, "allocation").status, "unmet");
});

test("#204: 途中の101個超過は後から修復されても未達成", () => {
  const sale = ordinary();
  sale.history.splice(2, 0, { action: "resend", A: "決済待ち", B: "決済待ち", note: "過剰確保" });
  const result = assessment(sale, "capacity");
  assert.equal(result.status, "unmet");
  assert.match(result.reason, /操作3.*101/);
});

test("#204: 決済成功時と購入後の購入者入れ替わりを検出する", () => {
  const wrong = ordinary();
  const payment = wrong.history[2];
  assert.ok(payment);
  Object.assign(payment, { A: "売り切れ", B: "購入確定" });
  assert.equal(assessment(wrong, "capacity").status, "unmet");
  const switched = ordinary();
  switched.history.push({ action: "resend", A: "売り切れ", B: "購入確定", note: "入れ替わり" });
  assert.equal(assessment(switched, "capacity").status, "unmet");
});
