import { test } from "node:test";
import assert from "node:assert/strict";
import { initial, assess, report, schema, gap, type Diagram } from "../src/domain/festival.ts";
import { replay } from "../src/runner/festival.ts";
const design: Diagram = {
  ...initial,
  nodes: [...initial.nodes, "s3", "dynamoDbTable", "cf", "waf", "lambda"],
  edges: [
    { from: "map", to: "cf" },
    { from: "cf", to: "s3" },
    { from: "api", to: "cf" },
    { from: "cf", to: "lambda" },
    { from: "lambda", to: "dynamoDbTable" },
    { from: "waf", to: "cf" },
  ],
  mapCache: true,
  signed: true,
  restricted: true,
  grant: true,
};
async function run(delta: Partial<Diagram>) {
  let minutes = 0;
  const d = schema.parse({ ...design, ...delta });
  assert.equal(gap(d), null);
  return report(d).parse(
    await replay(d, {
      async read() {
        return minutes;
      },
      async write(n) {
        minutes = n;
      },
    }),
  );
}
test("WAF の対象を広げると保存済みのマップも拒否される", async () => {
  const rows = await run({ onlyApi: false });
  assert.equal(rows[1]?.status, 403);
  assert.deepEqual(
    assess(rows, true).map((a) => a.status),
    ["unmet", "achieved", "achieved", "unmet"],
  );
});
test("集計だけでは拒否せず、署名や許可が欠けると A も拒否する", async () => {
  assert.equal((await run({ block: false }))[3]?.reads, 1);
  for (const config of [{ grant: false }, { signed: false }, { match: "A" as const }])
    assert.equal((await run(config))[2]?.status, 403);
});
test("直通の記録が欠けた結果を判定に渡さない", async () => {
  const rows = await run({});
  assert.equal(report(design).safeParse(rows.slice(0, 5)).success, false);
  assert.equal(rows[5]?.calls, 0);
  assert.equal(rows[5]?.status, 403);
});
test("別の REST API を公開すると、通常の経路で拒否しても未達成", async () => {
  const rows = await run({
    nodes: [...design.nodes, "gateway"],
    edges: [...design.edges, { from: "gateway", to: "dynamoDbTable" }],
  });
  assert.equal(rows[6]?.reads, 1);
  assert.equal(assess(rows, false)[2]?.status, "unmet");
});
test("接続先のない図や重複する経路を実行しない", () => {
  assert.ok(gap(initial));
  assert.equal(
    schema.safeParse({ ...design, edges: [...design.edges, { from: "api", to: "cf" }] }).success,
    false,
  );
});
