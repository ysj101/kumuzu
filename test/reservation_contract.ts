import assert from "node:assert/strict";
import { test } from "node:test";
import type { OpenDatabase } from "../src/runner/reservation/routes.ts";
import { prepare, inventory } from "../src/runner/reservation/store.ts";
import { unguarded, empty, reserve } from "../src/domain/reservation/model.ts";
export function reservationContract(open: OpenDatabase) {
  routeTests(open);
  test("同じバージョン番号の競合と期限後の通知をDynamoDBで再現する", async () => {
    const db = await open();
    try {
      await prepare(db);
      for (const enabled of [false, true]) {
        const trial = crypto.randomUUID();
        const table = inventory(db, trial, "one");
        await table.write(empty);
        const a = await table.read(),
          b = await table.read();
        assert.ok(a && b);
        const first = reserve(a, "A", 0);
        const guards = { ...unguarded, version: enabled };
        assert.ok(await table.write(first, { before: a, guards, now: 0 }));
        assert.equal(
          await table.write(reserve(b, "B", 0), { before: b, guards, now: 0 }),
          !enabled,
        );
        assert.equal((await table.read())?.owner, enabled ? "A" : "B");
        await table.write({ ...reserve(first, "B", 16), state: "paid" });
        assert.equal(
          await table.write(
            { ...first, state: "paid" },
            {
              before: first,
              guards: { ...unguarded, identity: enabled, active: enabled, deadline: enabled },
              now: 30,
            },
          ),
          !enabled,
        );
        assert.equal((await table.read())?.owner, enabled ? "B" : "A");
        assert.equal(await inventory(db, trial, "two").read(), null);
      }
    } finally {
      db.destroy();
    }
  });
}
import { reservationRoutes } from "../src/runner/reservation/routes.ts";
import { simulate } from "../src/runner/reservation/simulate.ts";
import { recordSchema, type Trial, type Action } from "../src/domain/reservation/model.ts";
function routeTests(open: OpenDatabase) {
  const node = { linked: true, table: "T1" };
  const design = {
    tables: ["T1", "T2"],
    checkout: true,
    entry: node,
    payment: node,
    version: true,
    active: true,
    identity: true,
    deadline: true,
  };
  test("決済の開始と通知の接続を実行側でも区別する", async () => {
    const app = reservationRoutes(open);
    for (const checkout of [false, true]) {
      const id = crypto.randomUUID();
      const send = (version: number, action: Action) =>
        app.request("/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id,
            version,
            action,
            first: "B",
            design: { ...design, checkout, payment: { ...node, linked: !checkout } },
          }),
        });
      const race = await send(0, "race");
      assert.equal(race.status, 200);
      const trial = recordSchema.parse(await race.json());
      assert.equal(trial.history[0]?.startedPaymentId, checkout ? "pay-B-0" : undefined);
      assert.equal(trial.history[0]?.after.state, "held");
      for (const a of ["pay", "fail", "boundary"] as const)
        assert.equal((await send(1, a)).status, 409);
      assert.equal((await send(1, "expire")).status, 200);
      const next = recordSchema.parse(await (await send(2, "next")).json());
      assert.equal(next.history.at(-1)?.startedPaymentId, checkout ? "pay-A-16" : undefined);
      assert.equal((await send(3, "early")).status, 409);
    }
  });
  test("同じバージョン番号の二重保存を防ぎ、応答を失った場合は保存済みの記録を返す", async () => {
    const id = crypto.randomUUID();
    const app = reservationRoutes(open);
    const send = (version: number, action: Action) =>
      app.request("/", {
        method: "POST",
        body: JSON.stringify({ id, version, action, first: "B", design }),
        headers: { "Content-Type": "application/json" },
      });
    const first = await send(0, "race");
    assert.equal(first.status, 200);
    assert.deepEqual(recordSchema.parse(await first.json()).history[0]?.accepted, ["B"]);
    const results = await Promise.all([send(1, "resend"), send(1, "expire")]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const winner = results.find((r) => r.ok);
    assert.ok(winner);
    const saved = recordSchema.parse(await winner.json());
    const event = saved.history.at(-1);
    assert.ok(event);
    assert.deepEqual(await (await send(1, event.action)).json(), saved);
  });
  test("期限境界、失敗後の再割当、重複通知、別テーブルと購入者の交代を確かめる", async () => {
    const db = await open();
    try {
      await prepare(db);
      async function play(actions: Action[], change: Partial<Trial["design"]> = {}) {
        const trial = recordSchema.parse({
          id: crypto.randomUUID(),
          history: [],
          design: { ...design, ...change },
          first: "B",
        });
        for (const a of actions) trial.history.push(await simulate(db, trial, a));
        const last = trial.history.at(-1);
        assert.ok(last);
        return last;
      }
      const double = await play(["race"], { version: false });
      assert.equal(double.accepted.length, 2);
      assert.equal(double.startedPaymentId, undefined);
      assert.equal(
        (await play(["race", "pay"], { payment: { linked: true, table: "T2" } })).result,
        "missing",
      );
      const boundary = await play(["race", "boundary"]);
      assert.equal(boundary.result, "rejected");
      assert.equal(boundary.after.state, "free");
      assert.equal((await play(["race", "boundary"], { deadline: false })).after.state, "paid");
      assert.equal((await play(["race", "fail", "next", "pay"])).after.owner, "A");
      const path: Action[] = ["race", "resend", "expire", "next"];
      assert.equal((await play([...path, "early"])).after.state, "held");
      assert.equal((await play([...path, "early"], { identity: false })).after.owner, "B");
      const late: Action[] = [...path, "pay", "late"];
      const final = await play([...late, "duplicate"]);
      assert.equal(final.after.owner, "A");
      assert.deepEqual(final.refunds, ["B"]);
      // 受付は1人だけ成功させ、決済通知の照合だけを外す。
      assert.equal((await play(late, { ...unguarded, version: true })).after.owner, "B");
    } finally {
      db.destroy();
    }
  });
}
