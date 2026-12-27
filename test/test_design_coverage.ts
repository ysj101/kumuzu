import assert from "node:assert/strict";
import { test } from "node:test";
import { challengePaths } from "../src/web/challengePaths.ts";
import { comparisons, type DesignComparison } from "./browser/designComparisons.ts";

// 導入時の既存URLだけを列挙する。配下を一括除外すると新しい設計画面を見落とす。
const existingPaths = new Set([
  "challenges/",
  "challenges/custom/",
  "challenges/orders/guide/",
  // main の注文入門（#325）にある既存の2画面。
  "challenges/orders/guide/delivery/",
  "challenges/orders/guide/audit/",
  "challenges/orders/follow-up/",
  "challenges/world-boss/",
  "challenges/world-boss/design/", // test_browser_world_boss.ts 直結とSQS経由
  "challenges/private-database/", // test_private_database.ts 経路・接続許可
]);

function checkCoverage(paths: string[], cases: DesignComparison[]) {
  const covered = new Set(existingPaths);
  for (const {
    path,
    variants: [a, b],
  } of cases) {
    assert.ok(paths.includes(path), `未登録のURL: ${path}`);
    for (const variant of [a, b]) {
      assert.ok(
        variant.design.trim() && variant.expected.trim(),
        `${path} 構成と期待値を記入してください`,
      );
    }
    assert.notEqual(a.design.trim(), b.design.trim(), `${path} AWS構成を変えてください`);
    assert.notEqual(a.expected.trim(), b.expected.trim(), `${path} 観測結果に差がありません`);
    covered.add(path);
  }
  assert.deepEqual(
    paths.filter((path) => !covered.has(path)),
    [],
    "新しいURLには構成比較を追加してください。設計を伴わないページは理由を明記してください。docs/challenge-design.md",
  );
}

test("公開する設計画面にはブラウザで実行する構成比較がある", () => {
  checkCoverage(challengePaths, comparisons);
});

test("既存のお題の配下でも比較漏れを検出し、同じ期待値の比較を拒否する", () => {
  assert.throws(
    () => checkCoverage([...challengePaths, "challenges/orders/new/"], comparisons),
    /構成比較/,
  );
  const example = comparisons[0];
  assert.ok(example);
  const [a, b] = example.variants;
  assert.throws(
    () =>
      checkCoverage(
        [example.path],
        [{ ...example, variants: [a, { ...b, expected: a.expected }] }],
      ),
    /観測結果/,
  );
});
