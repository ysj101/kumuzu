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
  const trial: Trial = { id: "trial", first: "A", design: initial, history };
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
