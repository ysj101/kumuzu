import assert from "node:assert/strict";
import { test } from "node:test";
import {
  choices,
  empty,
  reserve,
  type Step,
  type Action,
} from "../src/domain/reservation/model.ts";
test("予約が重複したら決済を止め、1人だけなら再送後も期限切れを試せる", () => {
  const race: Step = {
    action: "race",
    before: empty,
    after: reserve(empty, "A", 0),
    accepted: ["A", "B"],
    notes: [],
    table: "T1",
    result: "ok",
    time: 0,
    refunds: [],
  };
  assert.deepEqual(choices([race]), []);
  const path: Action[] = ["race", "resend", "expire", "next", "pay", "late", "duplicate"];
  const history: Step[] = [];
  for (const action of path) {
    assert.ok(choices(history).includes(action));
    history.push({
      ...race,
      action,
      after: action === "expire" ? empty : race.after,
      accepted: action === "race" || action === "next" ? ["A"] : [],
    });
  }
  assert.deepEqual(choices(history), []);
});
