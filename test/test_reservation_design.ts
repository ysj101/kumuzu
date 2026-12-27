import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, missing, removeTable, type Diagram } from "../src/domain/reservation/model.ts";
test("別テーブルへの接続も実行でき、削除したテーブルへの接続だけが外れる", () => {
  const d: Diagram = {
    ...initial,
    tables: ["T1", "T2"],
    entry: { linked: true, table: "T1" },
    payment: { linked: true, table: "T2" },
  };
  assert.equal(missing(d), "");
  const next = removeTable(d, "T2");
  assert.equal(next.entry?.table, "T1");
  assert.equal(next.payment?.table, "");
  assert.match(missing(next), /決済通知/);
});
