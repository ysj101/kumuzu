import { test } from "node:test";
import assert from "node:assert/strict";
import { assessReservation } from "../src/domain/reservation/assessment.ts";
import { initial, empty, reserve, type Step, type Trial } from "../src/domain/reservation/model.ts";
const a = reserve(empty, "A", 0);
const b = reserve(empty, "B", 16);
const paid = { ...b, state: "paid" } satisfies Step["after"];
const race: Step = {
  action: "race",
  time: 0,
  before: empty,
  after: a,
  accepted: ["A"],
  table: "T1",
  result: "ok",
  notes: [],
  refunds: [],
};
const retry: Step = { ...race, action: "resend", accepted: [], before: a, time: 5 };
const late: Step = {
  ...retry,
  action: "late",
  before: paid,
  after: paid,
  time: 30,
  refunds: ["A"],
  result: "rejected",
};
const normal: Step[] = [
  race,
  retry,
  { ...retry, action: "expire", time: 15, after: empty },
  { ...race, action: "next", accepted: ["B"], time: 16, after: b },
  { ...retry, action: "pay", time: 20, before: b, after: paid },
  late,
];
function status(history: Step[]) {
  const trial: Trial = {
    id: "trial",
    first: "A",
    design: { ...initial, checkout: true, payment: { linked: true, table: "T1" } },
    history,
  };
  return assessReservation(trial, true).map((a) => a.status);
}
test("申込者への二重の成功応答を最終状態だけで見逃さない", () => {
  assert.deepEqual(status([{ ...race, accepted: ["A", "B"] }, ...normal.slice(1)]), [
    "unmet",
    "unmet",
    "unmet",
  ]);
  assert.deepEqual(status([race]), ["achieved", "unobserved", "unobserved"]);
});
test("無関係な再送があっても達成し、購入者変更や期限の延長は検出する", () => {
  assert.deepEqual(status([...normal, { ...late, action: "duplicate" }]), [
    "achieved",
    "achieved",
    "achieved",
  ]);
  assert.equal(status(normal.slice(0, -1)).at(-1), "unobserved");
  assert.equal(status([...normal, { ...late, after: { ...a, state: "paid" } }]).at(-1), "unmet");
  assert.equal(
    status([race, { ...retry, after: { ...a, expires: 20 } }, ...normal.slice(2)]).at(-1),
    "unmet",
  );
});

import { compareTrials } from "../src/domain/reservation/comparison.ts";
test("在庫の更新方法を変えた2回の応答と保存結果を順不同で照合する", () => {
  const guarded: Trial = {
    id: "1",
    design: {
      ...initial,
      version: true,
      entry: { table: "T1", linked: true },
      payment: { table: "T1", linked: true },
    },
    first: "A",
    history: [race],
  };
  const both: Trial = {
    ...guarded,
    id: "2",
    design: { ...guarded.design, version: false },
    history: [{ ...race, accepted: ["A", "B"], after: reserve(empty, "B", 0) }],
  };
  const compared = (...t: Trial[]) => compareTrials(t, false)[0]?.status;
  assert.equal(compared(guarded, both), "achieved");
  assert.equal(compared(both, guarded), "achieved");
  for (const changed of [
    guarded,
    { ...both, history: [] },
    { ...both, first: "B" as const },
    { ...both, design: { ...both.design, deadline: true } },
    { ...both, design: { ...both.design, checkout: true } },
    { ...both, design: { ...both.design, payment: { table: "T2", linked: true } } },
    { ...both, history: [race] },
  ]) {
    assert.equal(compared(guarded, changed), "unobserved");
  }
});
