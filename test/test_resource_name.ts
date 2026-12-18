import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceNameOf } from "../src/domain/orders/resourceName.ts";
import { nodeOf } from "./design_fixtures.ts";

const AWS_NAME_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

test("resourceNameOf は名前とノードの ID からリソース名を作る", () => {
  assert.equal(
    resourceNameOf(nodeOf("queue001", "sqsQueue", "shipping")),
    "kumuzu-shipping-queue001",
  );
});

test("同じ名前を付けた 2 個のノードは別のリソース名になる", () => {
  const first = resourceNameOf(nodeOf("queue001", "sqsQueue", "orders"));
  const second = resourceNameOf(nodeOf("queue002", "sqsQueue", "orders"));

  assert.notEqual(first, second);
});

test("resourceNameOf は使えない文字を区切りに直し、前後の区切りを落とす", () => {
  assert.equal(
    resourceNameOf(nodeOf("queue001", "sqsQueue", "  Shipping Team / v2!  ")),
    "kumuzu-shipping-team-v2-queue001",
  );
  assert.equal(resourceNameOf(nodeOf("queue001", "sqsQueue", "a.b__c")), "kumuzu-a-b__c-queue001");
});

test("resourceNameOf は全角英数字を半角にそろえる", () => {
  assert.equal(resourceNameOf(nodeOf("queue001", "sqsQueue", "ＡＢＣ１")), "kumuzu-abc1-queue001");
});

test("使える文字が残らない名前は、サービス種別の語で代える", () => {
  assert.equal(
    resourceNameOf(nodeOf("queue001", "sqsQueue", "配送キュー")),
    "kumuzu-queue-queue001",
  );
  assert.equal(resourceNameOf(nodeOf("topic001", "snsTopic", "")), "kumuzu-topic-topic001");
  assert.equal(resourceNameOf(nodeOf("topic001", "snsTopic", "---")), "kumuzu-topic-topic001");
});

test("長い名前でも上限に収まり、ノードの ID は削られない", () => {
  const longestId = "a".repeat(16);
  const names = [
    resourceNameOf(nodeOf("queue001", "sqsQueue", "x".repeat(500))),
    resourceNameOf(nodeOf(longestId, "sqsQueue", "x".repeat(500))),
    resourceNameOf(nodeOf(longestId, "sqsQueue", `${"x".repeat(55)}-${"y".repeat(50)}`)),
  ];

  names.forEach((name) => assert.match(name, AWS_NAME_PATTERN));
  assert.equal(names[0]?.length, 80);
  assert.ok(names[1]?.endsWith(`-${longestId}`));
  assert.ok(!names[2]?.includes("--"));
});

test("どんな名前からも AWS の命名規則に合う名前ができる", () => {
  const labels = ["", " ", "🙂", "a/b\\c", "名前 with space", "__", "-a-", "A".repeat(81), "\n\t"];

  labels.forEach((label) => {
    assert.match(resourceNameOf(nodeOf("queue001", "sqsQueue", label)), AWS_NAME_PATTERN, label);
  });
});
