import assert from "node:assert/strict";
import { test } from "node:test";
import { centerOf, edgePointOf } from "../src/web/design/geometry.ts";

const BOX = { x: 100, y: 100, width: 200, height: 100 };

test("箱の中心は、左上の角に大きさの半分を足した点", () => {
  assert.deepEqual(centerOf(BOX), { x: 200, y: 150 });
});

test("縁の交点は、中心から相手へ引いた直線が箱から出る点", () => {
  assert.deepEqual(edgePointOf(BOX, { x: 600, y: 150 }), { x: 300, y: 150 });
  assert.deepEqual(edgePointOf(BOX, { x: -200, y: 150 }), { x: 100, y: 150 });
  assert.deepEqual(edgePointOf(BOX, { x: 200, y: 400 }), { x: 200, y: 200 });
  assert.deepEqual(edgePointOf(BOX, { x: 200, y: -100 }), { x: 200, y: 100 });
  // 斜めは、先にはみ出す軸の縁で止まる
  assert.deepEqual(edgePointOf(BOX, { x: 400, y: 350 }), { x: 250, y: 200 });
});

test("箱の中の点を指したときは、中心と相手を結んだ線のまま伸ばさない", () => {
  assert.deepEqual(edgePointOf(BOX, { x: 250, y: 150 }), { x: 250, y: 150 });
  assert.deepEqual(edgePointOf(BOX, centerOf(BOX)), centerOf(BOX));
});
