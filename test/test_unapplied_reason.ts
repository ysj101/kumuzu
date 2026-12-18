import assert from "node:assert/strict";
import { test } from "node:test";
import type { ApplyResult } from "../src/domain/orders/applyResult.ts";
import { unappliedReason } from "../src/runner/orders/runs/unappliedReason.ts";

const AVAILABLE_NODE = { status: "available", resourceName: "n", resourceArn: "arn" } as const;
const AVAILABLE_CONNECTION = { status: "available", subscriptionArn: "sub" } as const;
const failed = (reason: string) => ({ status: "failed", reason }) as const;

test("全要素が利用可能、または要素が無ければ理由は無い", () => {
  const applied: ApplyResult = {
    nodes: { a: AVAILABLE_NODE },
    connections: { c: AVAILABLE_CONNECTION },
  };

  assert.equal(unappliedReason(applied), undefined);
  assert.equal(unappliedReason({ nodes: {}, connections: {} }), undefined);
});

test("ノードか接続のどちらか 1 つでも失敗していれば理由を返す", () => {
  const nodeFailed: ApplyResult = { nodes: { a: failed("作成に失敗") }, connections: {} };
  const connectionFailed: ApplyResult = {
    nodes: { a: AVAILABLE_NODE },
    connections: { c: failed("購読に失敗") },
  };

  assert.match(unappliedReason(nodeFailed) ?? "", /実行しませんでした: 作成に失敗$/);
  assert.match(unappliedReason(connectionFailed) ?? "", /実行しませんでした: 購読に失敗$/);
});

test("同じ理由はまとめ、違う理由は並べる", () => {
  const applied: ApplyResult = {
    nodes: { a: failed("接続できません"), b: failed("接続できません") },
    connections: { c: failed("購読に失敗") },
  };

  assert.match(unappliedReason(applied) ?? "", /: 接続できません \/ 購読に失敗$/);
});
