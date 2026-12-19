import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WITHOUT_CONNECTIONS,
  type ConfigurationElement,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import type { Point } from "../src/web/design/geometry.ts";
import { innermostFrameAt, type Bounds } from "../src/web/design/innermostFrame.ts";
import {
  boundsOf,
  contentAreaOf,
  FRAME_LAYOUT,
  INSTANCE_CARD_SIZE,
} from "../src/web/privateDatabase/areaLayout.ts";
import {
  parentIdOf,
  placeElement,
  resizeFrameBy,
  type PlacementEdit,
} from "../src/web/privateDatabase/configurationEditing.ts";
import { clampedSize, frameSizeLimitsOf } from "../src/web/privateDatabase/frameSizeLimits.ts";
import {
  isAreaFrame,
  type AreaFrame,
  type ElementKind,
} from "../src/web/privateDatabase/placement.ts";

type Configuration = PrivateDatabaseConfiguration;

const SHRINK_EVERYTHING: Point = { x: -10_000, y: -10_000 };
const GROW_A_LOT: Point = { x: 10_000, y: 10_000 };

const placedConfiguration = (edit: PlacementEdit): Configuration => {
  assert.ok(edit.placed, edit.placed ? "" : edit.reason);
  return edit.configuration;
};

const placeAll = (steps: [string, ElementKind, Point][]): Configuration =>
  steps.reduce<Configuration>(
    (configuration, [id, kind, point]) =>
      placedConfiguration(placeElement(configuration, id, kind, point)),
    { elements: [], ...WITHOUT_CONNECTIONS },
  );

// VPC の左半分にサブネット、その中に EC2 を一つ
const NESTED = placeAll([
  ["vpc00001", "vpc", { x: 500, y: 220 }],
  ["subnet01", "subnet", { x: 260, y: 260 }],
  ["server01", "ec2Instance", { x: 260, y: 260 }],
]);

const frameById = (configuration: Configuration, id: string): AreaFrame => {
  const frame = configuration.elements.filter(isAreaFrame).find((f) => f.id === id);
  assert.ok(frame, `${id} がありません`);
  return frame;
};

const rightOf = ({ x, width }: Bounds) => x + width;
const bottomOf = ({ y, height }: Bounds) => y + height;

const isInside = (inner: Bounds, outer: Bounds): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  rightOf(inner) <= rightOf(outer) &&
  bottomOf(inner) <= bottomOf(outer);

const fits = (size: { width: number; height: number }, area: Bounds): boolean =>
  size.width <= area.width && size.height <= area.height;

test("空の枠は、見出しと新しく置く中身一つ分より小さくならない", () => {
  const empty = placeAll([
    ["vpc00001", "vpc", { x: 500, y: 220 }],
    ["subnet01", "subnet", { x: 260, y: 260 }],
  ]);
  const subnet = frameById(resizeFrameBy(empty, "subnet01", SHRINK_EVERYTHING), "subnet01");
  assert.ok(subnet.bounds.width < FRAME_LAYOUT.subnet.size.width);
  assert.ok(fits(INSTANCE_CARD_SIZE, contentAreaOf(subnet)));
  assert.ok(subnet.bounds.width >= FRAME_LAYOUT.subnet.minWidth);

  const vpcOnly: Configuration = {
    elements: [frameById(empty, "vpc00001")],
    ...WITHOUT_CONNECTIONS,
  };
  const vpc = frameById(resizeFrameBy(vpcOnly, "vpc00001", SHRINK_EVERYTHING), "vpc00001");
  assert.ok(vpc.bounds.width < FRAME_LAYOUT.vpc.size.width);
  assert.ok(fits(FRAME_LAYOUT.subnet.size, contentAreaOf(vpc)));
  assert.ok(vpc.bounds.width >= FRAME_LAYOUT.vpc.minWidth);
});

test("入れ子の枠は、中の枠とカードを余白ごと囲む大きさで止まる", () => {
  const shrunkSubnet = resizeFrameBy(NESTED, "subnet01", SHRINK_EVERYTHING);
  const subnet = frameById(shrunkSubnet, "subnet01");
  const server = shrunkSubnet.elements.find((element) => element.id === "server01");
  assert.ok(server);
  assert.ok(isInside(boundsOf(server), contentAreaOf(subnet)));

  const shrunkVpc = resizeFrameBy(shrunkSubnet, "vpc00001", SHRINK_EVERYTHING);
  const vpc = frameById(shrunkVpc, "vpc00001");
  assert.ok(isInside(subnet.bounds, contentAreaOf(vpc)));
  const { padding } = FRAME_LAYOUT.vpc;
  const touchesRight = rightOf(subnet.bounds) + padding === rightOf(vpc.bounds);
  const atEmptyMinimum = fits(FRAME_LAYOUT.subnet.size, contentAreaOf(vpc));
  assert.ok(touchesRight || atEmptyMinimum);
});

test("中身が右下の端に接しているときは、それ以上小さくできない", () => {
  const vpc = frameById(NESTED, "vpc00001");
  const area = contentAreaOf(vpc);
  const atCorner: Bounds = {
    x: rightOf(area) - INSTANCE_CARD_SIZE.width,
    y: bottomOf(area) - INSTANCE_CARD_SIZE.height,
    ...INSTANCE_CARD_SIZE,
  };
  const limits = frameSizeLimitsOf(vpc, [atCorner], null);
  assert.deepEqual(limits.min, { width: vpc.bounds.width, height: vpc.bounds.height });
  assert.deepEqual(clampedSize({ width: 1, height: 1 }, limits), limits.min);
});

test("中の枠は、所属先の枠の中身を置ける範囲までしか広がらない", () => {
  const grown = resizeFrameBy(NESTED, "subnet01", GROW_A_LOT);
  const vpc = frameById(grown, "vpc00001");
  const subnet = frameById(grown, "subnet01");
  const area = contentAreaOf(vpc);
  assert.equal(rightOf(subnet.bounds), rightOf(area));
  assert.equal(bottomOf(subnet.bounds), bottomOf(area));
  assert.ok(subnet.bounds.width * subnet.bounds.height < vpc.bounds.width * vpc.bounds.height);
});

test("VPC には上限が無く、求めた分だけ広がる", () => {
  const before = frameById(NESTED, "vpc00001").bounds;
  const after = frameById(resizeFrameBy(NESTED, "vpc00001", GROW_A_LOT), "vpc00001").bounds;
  assert.deepEqual(after, {
    ...before,
    width: before.width + GROW_A_LOT.x,
    height: before.height + GROW_A_LOT.y,
  });
});

test("大きさを変えても、左上と中身の位置と所属は変わらない", () => {
  const others = (configuration: Configuration): ConfigurationElement[] =>
    configuration.elements.filter((element) => element.id !== "vpc00001");
  const resized = resizeFrameBy(NESTED, "vpc00001", GROW_A_LOT);
  assert.deepEqual(others(resized), others(NESTED));
  const { x, y } = frameById(resized, "vpc00001").bounds;
  const origin = frameById(NESTED, "vpc00001").bounds;
  assert.deepEqual({ x, y }, { x: origin.x, y: origin.y });
});

test("枠でない要素や無い要素を指したときは、構成を変えない", () => {
  assert.equal(resizeFrameBy(NESTED, "server01", GROW_A_LOT), NESTED);
  assert.equal(resizeFrameBy(NESTED, "missing1", GROW_A_LOT), NESTED);
});

// 決まった種から作る乱数。落ちたときに同じ並びを再現できる
const randomFrom = (seed: number) => {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state.value / 2_147_483_648;
  };
};

const RANDOM_SEED = 136;
const RANDOM_STEPS = 400;
const MAX_STEP_PX = 600;

const TWO_SUBNETS = placeAll([
  ["vpc00001", "vpc", { x: 500, y: 220 }],
  ["subnet01", "subnet", { x: 260, y: 260 }],
  ["subnet02", "subnet", { x: 720, y: 260 }],
  ["server01", "ec2Instance", { x: 260, y: 260 }],
  ["server02", "ec2Instance", { x: 720, y: 260 }],
]);

const ancestorsOf = (configuration: Configuration, element: ConfigurationElement): AreaFrame[] => {
  const parentId = parentIdOf(element);
  if (parentId === null) return [];
  const parent = frameById(configuration, parentId);
  return [...ancestorsOf(configuration, parent), parent];
};

// 兄弟の枠どうしの重なりは動かしたときと同じく許すので、先祖の枠の中だけで最も内側を確かめる
const assertNestingHolds = (configuration: Configuration, step: number) => {
  for (const element of configuration.elements) {
    const ancestors = ancestorsOf(configuration, element);
    const parent = ancestors.at(-1);
    if (parent === undefined) continue;
    const bounds = boundsOf(element);
    assert.ok(isInside(bounds, contentAreaOf(parent)), `${step} 手目で ${element.id} がはみ出した`);
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const chain = isAreaFrame(element) ? [...ancestors, element] : ancestors;
    const expected = chain.at(-1)?.id;
    assert.equal(innermostFrameAt(chain, center)?.id, expected, `${step} 手目で ${element.id}`);
  }
};

test("どう大きさを変えても、中身は所属先の中に収まり、最も内側の枠は所属先のまま", () => {
  const random = randomFrom(RANDOM_SEED);
  const ids = ["vpc00001", "subnet01", "subnet02"];
  const delta = () => Math.round((random() * 2 - 1) * MAX_STEP_PX);
  Array.from({ length: RANDOM_STEPS }).reduce<Configuration>((configuration, _, step) => {
    const id = ids[Math.floor(random() * ids.length)] ?? "vpc00001";
    const next = resizeFrameBy(configuration, id, { x: delta(), y: delta() });
    assertNestingHolds(next, step);
    return next;
  }, TWO_SUBNETS);
});
