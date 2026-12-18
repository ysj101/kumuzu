import assert from "node:assert/strict";
import { test } from "node:test";
import type { Point } from "../src/web/design/geometry.ts";
import { innermostFrameAt, type Frame } from "../src/web/design/innermostFrame.ts";

const frameOf = (id: string, x: number, y: number, width: number, height: number): Frame => ({
  id,
  bounds: { x, y, width, height },
});

const OUTER = frameOf("outer", 100, 100, 400, 300);
const INNER = frameOf("inner", 150, 160, 200, 120);
const INNERMOST = frameOf("innermost", 170, 180, 60, 40);

const idAt = (frames: Frame[], x: number, y: number): string | undefined =>
  innermostFrameAt(frames, { x, y })?.id;

test("枠が一つも無ければ、どの点も枠に入らない", () => {
  assert.equal(idAt([], 0, 0), undefined);
  assert.equal(idAt([], 150, 150), undefined);
});

test("どの枠の外の点も、枠に入らない", () => {
  const frames = [OUTER, INNER];

  const outside: Point[] = [
    { x: 0, y: 0 },
    { x: 99, y: 250 },
    { x: 600, y: 250 },
    { x: 300, y: 50 },
    { x: 300, y: 450 },
  ];
  for (const { x, y } of outside) {
    assert.equal(idAt(frames, x, y), undefined, `(${x}, ${y})`);
  }
});

test("枠線の上の点は枠に入り、線を一つでも越えると入らない", () => {
  const { x, y, width, height } = OUTER.bounds;
  const right = x + width;
  const bottom = y + height;
  const middleX = x + width / 2;
  const middleY = y + height / 2;

  const onBorder: Point[] = [
    { x, y: middleY },
    { x: right, y: middleY },
    { x: middleX, y },
    { x: middleX, y: bottom },
    { x, y },
    { x: right, y: bottom },
  ];
  const justOutside: Point[] = [
    { x: x - 1, y: middleY },
    { x: right + 1, y: middleY },
    { x: middleX, y: y - 1 },
    { x: middleX, y: bottom + 1 },
  ];
  for (const point of onBorder) {
    assert.equal(idAt([OUTER], point.x, point.y), "outer", `線の上 (${point.x}, ${point.y})`);
  }
  for (const point of justOutside) {
    assert.equal(idAt([OUTER], point.x, point.y), undefined, `線の外 (${point.x}, ${point.y})`);
  }
});

test("入れ子の枠では、並び順にかかわらず最も内側を選ぶ", () => {
  for (const frames of [
    [OUTER, INNER, INNERMOST],
    [INNERMOST, INNER, OUTER],
    [INNER, INNERMOST, OUTER],
  ]) {
    assert.equal(idAt(frames, 190, 200), "innermost");
    assert.equal(idAt(frames, 300, 250), "inner");
    assert.equal(idAt(frames, 450, 350), "outer");
  }
});

test("内側の枠の線の上の点は、内側の枠に入る", () => {
  const { x, y } = INNER.bounds;

  assert.equal(idAt([OUTER, INNER], x, y), "inner");
  assert.equal(idAt([OUTER, INNER], x - 1, y), "outer");
});

test("同じ大きさの枠が重なるところでは、一覧の後ろの（上に描く）枠を選ぶ", () => {
  const left = frameOf("left", 0, 0, 200, 100);
  const right = frameOf("right", 150, 0, 200, 100);

  assert.equal(idAt([left, right], 175, 50), "right");
  assert.equal(idAt([right, left], 175, 50), "left");
  assert.equal(idAt([left, right], 100, 50), "left");
  assert.equal(idAt([left, right], 300, 50), "right");
});

test("大きさの違う枠が重なるところでは、小さい方を選ぶ", () => {
  const large = frameOf("large", 0, 0, 300, 200);
  const small = frameOf("small", 250, 150, 100, 100);

  assert.equal(idAt([small, large], 275, 175), "small");
  assert.equal(idAt([large, small], 275, 175), "small");
});

test("渡した枠の型のまま返す", () => {
  type Tagged = Frame & { tag: string };
  const tagged: Tagged = { ...OUTER, tag: "kept" };

  assert.equal(innermostFrameAt([tagged], { x: 200, y: 200 })?.tag, "kept");
});
