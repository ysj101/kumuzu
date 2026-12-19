import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WITHOUT_CONNECTIONS,
  privateDatabaseConfigurationSchema,
  SUBNET_CIDR_BLOCKS,
  type ConfigurationElement,
  type PrivateDatabaseConfiguration,
  type Subnet,
  type Vpc,
} from "../src/domain/privateDatabase/configuration.ts";
import type { Point } from "../src/web/design/geometry.ts";
import type { Bounds } from "../src/web/design/innermostFrame.ts";
import { boundsOf, contentAreaOf, FRAME_LAYOUT } from "../src/web/privateDatabase/areaLayout.ts";
import {
  dropPointFor,
  moveElement,
  placeElement,
  removeElement,
  renameElement,
  setRoutesToInternet,
  type PlacementEdit,
} from "../src/web/privateDatabase/configurationEditing.ts";
import {
  instancePlacementAt,
  subnetMovePlacementAt,
  subnetPlacementAt,
  vpcPlacementAt,
  type ElementKind,
} from "../src/web/privateDatabase/placement.ts";
import {
  connectionOf,
  FROM_INTERNET,
  fromInstance,
  INTERNET,
} from "./private_database_fixtures.ts";

const EMPTY: PrivateDatabaseConfiguration = { elements: [], ...WITHOUT_CONNECTIONS };
const NO_MOVE: Point = { x: 0, y: 0 };

const vpcAt = (id: string, x: number, y: number): Vpc => ({
  kind: "vpc",
  id,
  label: id,
  bounds: { x, y, ...FRAME_LAYOUT.vpc.size },
});

const subnetAt = (
  id: string,
  vpc: Vpc,
  x: number,
  y: number,
  cidrBlock = "10.0.0.0/24",
): Subnet => ({
  kind: "subnet",
  id,
  label: id,
  bounds: { x, y, ...FRAME_LAYOUT.subnet.size },
  vpcId: vpc.id,
  cidrBlock,
  routesToInternet: false,
});

const centerOf = ({ x, y, width, height }: Bounds): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

const VPC_A = vpcAt("vpca0001", 0, 0);
const VPC_B = vpcAt("vpcb0001", 0, 400);
const SUBNET_A = subnetAt("subneta1", VPC_A, 16, 56);
const FRAMES = [VPC_A, VPC_B, SUBNET_A];
const IN_SUBNET_A = centerOf(SUBNET_A.bounds);
const IN_VPC_A_ONLY: Point = { x: 700, y: 200 };
const OUTSIDE_EVERY_FRAME: Point = { x: 1200, y: 100 };

const placedConfiguration = (edit: PlacementEdit): PrivateDatabaseConfiguration => {
  assert.ok(edit.placed, edit.placed ? "" : `断られました: ${edit.reason}`);
  return edit.configuration;
};

const reasonOf = (edit: PlacementEdit): string => {
  assert.ok(!edit.placed, "置けてしまいました");
  return edit.reason;
};

const elementById = (configuration: PrivateDatabaseConfiguration, id: string) => {
  const element = configuration.elements.find((candidate) => candidate.id === id);
  assert.ok(element, `${id} がありません`);
  return element;
};

const membershipOf = (element: ConfigurationElement): [string, string | null] => {
  switch (element.kind) {
    case "vpc":
      return [element.id, null];
    case "subnet":
      return [element.id, element.vpcId];
    case "ec2Instance":
      return [element.id, element.subnetId];
  }
};

const isInside = (inner: Bounds, outer: Bounds): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const placeAll = (steps: [string, ElementKind, Point][]): PrivateDatabaseConfiguration =>
  steps.reduce(
    (configuration, [id, kind, point]) =>
      placedConfiguration(placeElement(configuration, id, kind, point)),
    EMPTY,
  );

// VPC を一つ、その左右にサブネット、各サブネットに EC2 を一つずつ置いた構成
const VPC_CENTER: Point = { x: 500, y: 220 };
const LEFT_HALF: Point = { x: 260, y: 260 };
const RIGHT_HALF: Point = { x: 720, y: 260 };
const IN_VPC_HEADER: Point = { x: 500, y: 80 };
const WEB_AND_DATABASE = placeAll([
  ["vpc00001", "vpc", VPC_CENTER],
  ["public01", "subnet", LEFT_HALF],
  ["private01", "subnet", RIGHT_HALF],
  ["web00001", "ec2Instance", LEFT_HALF],
  ["database01", "ec2Instance", RIGHT_HALF],
]);

test("VPC は枠の外に置け、ほかの VPC やサブネットの中には置けない", () => {
  assert.deepEqual(vpcPlacementAt([], { x: 0, y: 0 }), { placed: true, parent: null });
  assert.deepEqual(vpcPlacementAt(FRAMES, OUTSIDE_EVERY_FRAME), { placed: true, parent: null });
  for (const point of [IN_VPC_A_ONLY, IN_SUBNET_A]) {
    assert.deepEqual(vpcPlacementAt(FRAMES, point), {
      placed: false,
      reason: "VPC はほかの VPC の外に置きます",
    });
  }
});

test("サブネットは VPC の中に置け、VPC の外やほかのサブネットの中には置けない", () => {
  assert.deepEqual(subnetPlacementAt(FRAMES, IN_VPC_A_ONLY), { placed: true, parent: VPC_A });
  assert.deepEqual(subnetPlacementAt(FRAMES, centerOf(VPC_B.bounds)), {
    placed: true,
    parent: VPC_B,
  });
  for (const frames of [FRAMES, []]) {
    assert.deepEqual(subnetPlacementAt(frames, OUTSIDE_EVERY_FRAME), {
      placed: false,
      reason: "サブネットは VPC の中に置きます",
    });
  }
  assert.deepEqual(subnetPlacementAt(FRAMES, IN_SUBNET_A), {
    placed: false,
    reason: "サブネットはほかのサブネットの中には置けません",
  });
});

test("EC2 インスタンスはサブネットの中に置け、サブネットの外には置けない", () => {
  assert.deepEqual(instancePlacementAt(FRAMES, IN_SUBNET_A), { placed: true, parent: SUBNET_A });
  for (const point of [IN_VPC_A_ONLY, OUTSIDE_EVERY_FRAME]) {
    assert.deepEqual(instancePlacementAt(FRAMES, point), {
      placed: false,
      reason: "EC2 インスタンスはサブネットの中に置きます",
    });
  }
  assert.equal(instancePlacementAt([], IN_SUBNET_A).placed, false);
});

test("サブネットは置いた VPC の中でだけ動かせる", () => {
  const others = [VPC_A, VPC_B];

  assert.deepEqual(subnetMovePlacementAt(others, IN_VPC_A_ONLY, SUBNET_A), {
    placed: true,
    parent: VPC_A,
  });
  assert.deepEqual(subnetMovePlacementAt(others, centerOf(VPC_B.bounds), SUBNET_A), {
    placed: false,
    reason: "サブネットは、置いた VPC の中でだけ動かせます",
  });
  assert.deepEqual(subnetMovePlacementAt(others, OUTSIDE_EVERY_FRAME, SUBNET_A), {
    placed: false,
    reason: "サブネットは VPC の中に置きます",
  });
});

test("置いた点で所属が決まり、範囲は空いている区画から順に割り当てる", () => {
  assert.ok(privateDatabaseConfigurationSchema.safeParse(WEB_AND_DATABASE).success);
  assert.deepEqual(
    WEB_AND_DATABASE.elements.map((element) => [element.id, element.label]),
    [
      ["vpc00001", "vpc-1"],
      ["public01", "subnet-1"],
      ["private01", "subnet-2"],
      ["web00001", "server-1"],
      ["database01", "server-2"],
    ],
  );
  assert.deepEqual(
    WEB_AND_DATABASE.elements.map((element) =>
      element.kind === "subnet"
        ? [element.vpcId, element.cidrBlock, element.routesToInternet]
        : element.kind === "ec2Instance"
          ? [element.subnetId]
          : [],
    ),
    [
      [],
      ["vpc00001", "10.0.0.0/24", false],
      ["vpc00001", "10.0.1.0/24", false],
      ["public01"],
      ["private01"],
    ],
  );
});

test("置いた枠とカードは、所属先の見出しの下に収まる", () => {
  for (const element of WEB_AND_DATABASE.elements) {
    const [, parentId] = membershipOf(element);
    if (parentId === null) continue;
    const parent = elementById(WEB_AND_DATABASE, parentId);
    assert.ok(parent.kind !== "ec2Instance");
    assert.ok(
      isInside(boundsOf(element), contentAreaOf(parent)),
      `${element.id} がはみ出しています`,
    );
  }
});

test("見出しの上に落としても、中身は見出しの下に置き、名前や切り替えを隠さない", () => {
  const vpc = elementById(WEB_AND_DATABASE, "vpc00001");
  const subnet = elementById(WEB_AND_DATABASE, "public01");
  assert.ok(vpc.kind === "vpc" && subnet.kind === "subnet");
  const onSubnetHeader = { x: subnet.bounds.x + 200, y: subnet.bounds.y + 10 };
  const withSubnet = placedConfiguration(
    placeElement(WEB_AND_DATABASE, "header01", "subnet", IN_VPC_HEADER),
  );
  const withInstance = placedConfiguration(
    placeElement(WEB_AND_DATABASE, "header02", "ec2Instance", onSubnetHeader),
  );

  assert.ok(
    boundsOf(elementById(withSubnet, "header01")).y >= vpc.bounds.y + FRAME_LAYOUT.vpc.headerHeight,
  );
  assert.ok(
    boundsOf(elementById(withInstance, "header02")).y >=
      subnet.bounds.y + FRAME_LAYOUT.subnet.headerHeight,
  );
});

test("置けない点に落とすと理由を返し、構成を変えない", () => {
  const before = structuredClone(WEB_AND_DATABASE);
  const cases: [ElementKind, Point, string][] = [
    ["vpc", VPC_CENTER, "VPC はほかの VPC の外に置きます"],
    ["subnet", OUTSIDE_EVERY_FRAME, "サブネットは VPC の中に置きます"],
    ["subnet", LEFT_HALF, "サブネットはほかのサブネットの中には置けません"],
    ["ec2Instance", IN_VPC_HEADER, "EC2 インスタンスはサブネットの中に置きます"],
    ["ec2Instance", OUTSIDE_EVERY_FRAME, "EC2 インスタンスはサブネットの中に置きます"],
  ];
  for (const [kind, point, reason] of cases) {
    assert.equal(reasonOf(placeElement(WEB_AND_DATABASE, "new00001", kind, point)), reason);
  }
  assert.deepEqual(WEB_AND_DATABASE, before);
});

test("区画を使い切った VPC には、割り当ての理由を示してサブネットを置かない", () => {
  const vpc = vpcAt("vpc00001", 0, 0);
  const corner = subnetAt("corner01", vpc, 16, 56);
  const full: PrivateDatabaseConfiguration = {
    ...WITHOUT_CONNECTIONS,
    elements: [
      vpc,
      ...SUBNET_CIDR_BLOCKS.map((cidrBlock, index) => ({
        ...corner,
        id: `full${index}`,
        cidrBlock,
      })),
    ],
  };

  assert.equal(
    reasonOf(placeElement(full, "new00001", "subnet", IN_VPC_A_ONLY)),
    "この VPC にはこれ以上サブネットを置けません",
  );
});

test("VPC を動かすと中のサブネットと EC2 も同じだけ動き、所属は変わらない", () => {
  const delta = { x: 120, y: 80 };
  const moved = placedConfiguration(
    moveElement(WEB_AND_DATABASE, "vpc00001", delta, { x: 1400, y: 900 }),
  );
  const shifted = (element: ConfigurationElement) => {
    const { x, y } = boundsOf(element);
    return { x: x + delta.x, y: y + delta.y };
  };

  for (const element of WEB_AND_DATABASE.elements) {
    const { x, y } = boundsOf(elementById(moved, element.id));
    assert.deepEqual({ x, y }, shifted(element), element.id);
  }
  assert.deepEqual(moved.elements.map(membershipOf), WEB_AND_DATABASE.elements.map(membershipOf));
  assert.ok(privateDatabaseConfigurationSchema.safeParse(moved).success);
});

test("VPC を構成図の左上より外へ動かすと、止まった分だけ中身も止まる", () => {
  const vpc = boundsOf(elementById(WEB_AND_DATABASE, "vpc00001"));
  const moved = placedConfiguration(
    moveElement(WEB_AND_DATABASE, "vpc00001", { x: -10_000, y: -10_000 }, OUTSIDE_EVERY_FRAME),
  );
  const applied = { x: -vpc.x, y: -vpc.y };

  for (const element of WEB_AND_DATABASE.elements) {
    const before = boundsOf(element);
    const after = boundsOf(elementById(moved, element.id));
    assert.deepEqual(
      { x: after.x, y: after.y },
      { x: before.x + applied.x, y: before.y + applied.y },
    );
  }
});

test("VPC はほかの VPC の中へは動かせない", () => {
  const twoVpcs = placedConfiguration(
    placeElement(WEB_AND_DATABASE, "vpc00002", "vpc", dropPointFor(WEB_AND_DATABASE, "vpc", null)),
  );
  const target = centerOf(boundsOf(elementById(twoVpcs, "vpc00001")));

  assert.equal(
    reasonOf(moveElement(twoVpcs, "vpc00002", NO_MOVE, target)),
    "VPC はほかの VPC の外に置きます",
  );
});

test("サブネットは自分の VPC の中で動き、中の EC2 も同じだけ動く", () => {
  const vpc = elementById(WEB_AND_DATABASE, "vpc00001");
  assert.ok(vpc.kind === "vpc");
  const offsetOf = (configuration: PrivateDatabaseConfiguration, id: string): Point => {
    const before = boundsOf(elementById(WEB_AND_DATABASE, id));
    const after = boundsOf(elementById(configuration, id));
    return { x: after.x - before.x, y: after.y - before.y };
  };
  const nudged = placedConfiguration(
    moveElement(WEB_AND_DATABASE, "public01", { x: -30, y: -5 }, LEFT_HALF),
  );
  const pushedDown = placedConfiguration(
    moveElement(WEB_AND_DATABASE, "public01", { x: 0, y: 500 }, LEFT_HALF),
  );

  assert.deepEqual(offsetOf(nudged, "public01"), { x: 0, y: -5 });
  assert.deepEqual(offsetOf(nudged, "web00001"), { x: 0, y: -5 });
  assert.deepEqual(offsetOf(nudged, "database01"), { x: 0, y: 0 });
  assert.ok(isInside(boundsOf(elementById(pushedDown, "public01")), contentAreaOf(vpc)));
  assert.equal(
    reasonOf(moveElement(WEB_AND_DATABASE, "public01", NO_MOVE, OUTSIDE_EVERY_FRAME)),
    "サブネットは VPC の中に置きます",
  );
  assert.equal(
    reasonOf(moveElement(WEB_AND_DATABASE, "public01", NO_MOVE, RIGHT_HALF)),
    "サブネットはほかのサブネットの中には置けません",
  );
});

test("EC2 インスタンスは落とした先のサブネットの所属になり、外へ落とすと戻る", () => {
  const moved = placedConfiguration(
    moveElement(WEB_AND_DATABASE, "database01", { x: -460, y: 0 }, LEFT_HALF),
  );
  const instance = elementById(moved, "database01");
  const subnet = elementById(moved, "public01");

  assert.ok(instance.kind === "ec2Instance" && instance.subnetId === "public01");
  assert.ok(subnet.kind !== "ec2Instance" && isInside(boundsOf(instance), contentAreaOf(subnet)));
  assert.equal(
    reasonOf(moveElement(WEB_AND_DATABASE, "database01", NO_MOVE, IN_VPC_HEADER)),
    "EC2 インスタンスはサブネットの中に置きます",
  );
});

test("ドラッグを使わずに置くと、親の中の空いている場所に重ならずに並ぶ", () => {
  const vpcPoint = dropPointFor(EMPTY, "vpc", null);
  const oneVpc = placedConfiguration(placeElement(EMPTY, "vpc00001", "vpc", vpcPoint));
  const vpc = elementById(oneVpc, "vpc00001");
  assert.ok(vpc.kind === "vpc");
  const withSubnets = ["subnet01", "subnet02"].reduce(
    (configuration, id) =>
      placedConfiguration(
        placeElement(configuration, id, "subnet", dropPointFor(configuration, "subnet", vpc)),
      ),
    oneVpc,
  );
  const [first, second] = ["subnet01", "subnet02"].map((id) =>
    boundsOf(elementById(withSubnets, id)),
  );
  assert.ok(first && second);

  assert.ok(first.x + first.width <= second.x, "二つ目のサブネットが一つ目に重なっています");
  assert.ok(isInside(second, contentAreaOf(vpc)));
  const below = dropPointFor(withSubnets, "vpc", null);
  assert.ok(below.y > vpc.bounds.y + vpc.bounds.height);
});

test("インターネットへつなぐ切り替えは、そのサブネットだけを変える", () => {
  const routed = setRoutesToInternet(WEB_AND_DATABASE, "public01", true);

  assert.deepEqual(
    routed.elements.flatMap((element) =>
      element.kind === "subnet" ? [[element.id, element.routesToInternet]] : [],
    ),
    [
      ["public01", true],
      ["private01", false],
    ],
  );
  assert.deepEqual(setRoutesToInternet(routed, "public01", false), WEB_AND_DATABASE);
});

test("EC2 を外すと、その EC2 が送り元か送り先の接続も外れ、ほかの接続は残る", () => {
  const toWeb = connectionOf("conn0001", FROM_INTERNET, "web00001", 443);
  const webToDatabase = connectionOf("conn0002", fromInstance("web00001"), "database01", 5432);
  const toDatabase = connectionOf("conn0003", FROM_INTERNET, "database01", 5432);
  const connected = {
    ...WEB_AND_DATABASE,
    internet: INTERNET,
    connections: [toWeb, webToDatabase, toDatabase],
  };

  assert.deepEqual(removeElement(connected, "web00001").connections, [toDatabase]);
  assert.deepEqual(removeElement(connected, "public01").connections, [toDatabase]);
  assert.deepEqual(removeElement(connected, "vpc00001").connections, []);
  assert.deepEqual(removeElement(connected, "vpc00001").internet, INTERNET);
  assert.ok(
    privateDatabaseConfigurationSchema.safeParse(removeElement(connected, "web00001")).success,
  );
});

test("枠を外すと中の枠とカードも外れ、名前は前後の空白を除いて付け直せる", () => {
  const withoutPublic = removeElement(WEB_AND_DATABASE, "public01");
  const withoutVpc = removeElement(WEB_AND_DATABASE, "vpc00001");

  assert.deepEqual(
    withoutPublic.elements.map(({ id }) => id),
    ["vpc00001", "private01", "database01"],
  );
  assert.deepEqual(withoutVpc, EMPTY);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(withoutPublic).success);
  assert.equal(
    elementById(renameElement(WEB_AND_DATABASE, "web00001", "  web  "), "web00001").label,
    "web",
  );
});
