import assert from "node:assert/strict";
import { test } from "node:test";
import type { OpenDatabase } from "../src/runner/reservation/routes.ts";
import { prepare, inventory } from "../src/runner/reservation/store.ts";
import { unguarded, empty, reserve } from "../src/domain/reservation/model.ts";
export function reservationContract(open: OpenDatabase) {
  test("同じ版の競合と期限後の通知をDynamoDBで再現する", async () => {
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
