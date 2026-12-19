import assert from "node:assert/strict";
import { test } from "node:test";
import { assessReservation } from "../src/domain/reservation/assessment.ts";
import type { Buyer, Method, Sale, Snapshot } from "../src/domain/reservation/sale.ts";
import {
  finishReservationRun,
  newReservationRun,
  retryReservationRun,
  withReservationLock,
} from "../src/web/reservation/run.ts";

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
function assessment(sale: Sale, id: string, extended = true, ended = false) {
  const result = assessReservation(sale, extended, ended).find(
    (item) => item.id === `reservation-${id}`,
  );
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
    assert.match(capacity.reason, new RegExp(`${winner} の購入が確定`));
  }
});

test("#204: 実行途中は未観測と次の操作、購入確定なしでの終了は未達成", () => {
  const sale: Sale = { method: "instant", history: [] };
  assert.equal(assessment(sale, "allocation").status, "unobserved");
  assert.match(assessment(sale, "capacity").nextAction, /申込/);
  sale.history = fixture().history.slice(0, 2);
  assert.equal(assessment(sale, "capacity").status, "unobserved");
  assert.match(assessment(sale, "capacity").nextAction, /決済成功/);
  assert.equal(assessment(sale, "capacity", true, true).status, "unmet");
  assert.match(assessment(sale, "capacity", true, true).reason, /購入確定なし/);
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

test("#205: 再送→15秒→再割り当て→次の購入→30秒の通知を先着と抽選の両向きで評価", () => {
  for (const [method, first] of [
    ["instant", "A"],
    ["draw", "A"],
    ["draw", "B"],
  ] as const) {
    const sale = fixture(method, first);
    assert.equal(assessment(sale, "delayed-payment").status, "achieved");
    assert.equal(assessment(sale, "capacity").status, "achieved");
    assert.match(
      assessment(sale, "delayed-payment").reason,
      /在庫が1個に戻りました。\n.*30秒.*\n.*返金要確認/,
    );
    assert.equal(
      assessReservation(sale, false).some((a) => a.id === "reservation-delayed-payment"),
      false,
    );
  }
});

test("#205: 未実行の段階は未観測で次の操作を案内し、早期終了は未達成", () => {
  for (let length = 0; length < 7; length++) {
    const sale = fixture();
    sale.history = sale.history.slice(0, length);
    const result = assessment(sale, "delayed-payment");
    assert.equal(result.status, "unobserved");
    assert.ok(result.nextAction);
    assert.equal(assessment(sale, "delayed-payment", true, true).status, "unmet");
  }
});

test("#205: 通常決済・再送省略・期限切れ前の通知・失敗への置換は達成にしない", () => {
  assert.equal(assessment(ordinary(), "delayed-payment").status, "unmet");
  for (const index of [2, 3, 4, 5]) {
    const omitted = fixture();
    omitted.history.splice(index, 1);
    assert.equal(assessment(omitted, "delayed-payment").status, "unmet");
  }
  const early = fixture();
  const payment = early.history[5];
  const notification = early.history[6];
  assert.ok(payment && notification);
  [early.history[5], early.history[6]] = [notification, payment];
  assert.equal(assessment(early, "delayed-payment").status, "unmet");
  const failed = fixture();
  const expiration = failed.history[3];
  assert.ok(expiration);
  expiration.action = "failure";
  assert.equal(assessment(failed, "delayed-payment").status, "unmet");
});

test("#205: 正しい操作名でも再送の変化・在庫未解放・通知で購入者変更・返金未確認は不一致", () => {
  for (const [index, patch] of [
    [2, { A: "期限切れ" }],
    [3, { A: "決済待ち" }],
    [6, { A: "購入確定", B: "売り切れ" }],
    [6, { A: "期限切れ" }],
  ] as const) {
    const sale = fixture();
    const step = sale.history[index];
    assert.ok(step);
    Object.assign(step, patch);
    assert.equal(assessment(sale, "delayed-payment").status, "unmet");
  }
});

test("#206: 通常決済後の同方式再挑戦は前の履歴と判定を残し、新ID・99個から開始", () => {
  const previous = newReservationRun("比較メモ", "draw", true);
  previous.sale = ordinary("draw", "B");
  previous.assessments = assessReservation(previous.sale, true);
  const snapshot = structuredClone(previous);
  const next = retryReservationRun(previous, true, []);
  assert.notEqual(next.run.id, previous.id);
  assert.equal(next.run.design, previous.design);
  assert.equal(next.run.sale.method, previous.sale.method);
  assert.deepEqual(next.past, [snapshot]);
  assert.deepEqual(previous, snapshot);
  assert.deepEqual(next.run.sale.history, []);
  assert.equal(
    next.run.assessments.find((a) => a.id === "reservation-capacity")?.status,
    "unobserved",
  );
  assert.equal(
    next.run.assessments.find((a) => a.id === "reservation-delayed-payment")?.status,
    "unobserved",
  );
  const again = retryReservationRun(next.run, true, next.past);
  assert.equal(again.past.length, 2);
  assert.equal(again.past[1]?.id, previous.id);
  assert.notEqual(again.run.id, next.run.id);
});

test("#206: 前の追加達成を新しい実行へ引き継がず、未完了の履歴は終了時に不一致", () => {
  const run = newReservationRun("設計", "instant", true);
  run.sale = fixture();
  run.assessments = assessReservation(run.sale, true);
  const next = retryReservationRun(run, true, []);
  assert.equal(next.past[0]?.assessments[2]?.status, "achieved");
  assert.equal(next.run.assessments[2]?.status, "unobserved");
  const incomplete = newReservationRun("途中", "instant", true);
  incomplete.sale.history = fixture().history.slice(0, 2);
  const archived = finishReservationRun(incomplete, true);
  assert.equal(archived.assessments[1]?.status, "unmet");
  assert.equal(archived.assessments[2]?.status, "unmet");
  assert.equal(incomplete.assessments[1]?.status, "unobserved");
});

test("#206: 同期的に二重実行を防ぎ、成功後は次の操作を逐次実行できる", async () => {
  const lock = { current: false };
  let calls = 0;
  const gate = { resolve: (): void => undefined };
  const promise = new Promise<void>((resolve) => {
    gate.resolve = resolve;
  });
  const first = withReservationLock(lock, async () => {
    calls++;
    await promise;
  });
  assert.equal(lock.current, true);
  await withReservationLock(lock, async () => {
    calls++;
  });
  assert.equal(calls, 1);
  gate.resolve();
  await first;
  assert.equal(lock.current, false);
  await withReservationLock(lock, async () => {
    calls++;
  });
  assert.equal(calls, 2);
});

test("#206: 通信失敗でもロックを解放し、同じ操作を再試行できる", async () => {
  const lock = { current: false };
  await assert.rejects(
    withReservationLock(lock, async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  assert.equal(lock.current, false);
  let retried = false;
  await withReservationLock(lock, async () => {
    retried = true;
  });
  assert.equal(retried, true);
});
