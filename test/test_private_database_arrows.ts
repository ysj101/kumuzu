import assert from "node:assert/strict";
import { test } from "node:test";
import {
  privateDatabaseConfigurationSchema,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import type { Point } from "../src/web/design/geometry.ts";
import {
  arrowBoxOf,
  canvasSizeOf,
  INSTANCE_CARD_SIZE,
  internetBoundsOf,
  INTERNET_MARK_SIZE,
} from "../src/web/privateDatabase/areaLayout.ts";
import {
  arrowEndsOf,
  connectElements,
  moveElement,
  placeElement,
  removeConnection,
  removeElement,
  removeInternet,
  setPublicIp,
  sourceNodeIdOf,
  type PlacementEdit,
} from "../src/web/privateDatabase/configurationEditing.ts";
import { INTERNET_MARK_ID } from "../src/web/privateDatabase/placement.ts";
import { portFromText } from "../src/web/privateDatabase/port.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  FROM_INTERNET,
  fromInstance,
  INTERNET,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PUBLIC_SUBNET,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

// 枠はどれも左上を原点に 480 × 320 で重なっているので、この点はどの枠にも入らない
const OUTSIDE_EVERY_FRAME: Point = { x: 600, y: 400 };
const IN_MAIN_VPC: Point = { x: 100, y: 100 };
const NO_MOVE: Point = { x: 0, y: 0 };
const NEW_ID = "arrow001";

const WITH_INTERNET: PrivateDatabaseConfiguration = {
  ...PRIVATE_DATABASE_CONFIGURATION,
  internet: INTERNET,
};

const WEB_PORT = 80;
const DATABASE_PORT = 3306;

const WITH_ARROWS: PrivateDatabaseConfiguration = {
  ...WITH_INTERNET,
  connections: [
    connectionOf("arrowin1", FROM_INTERNET, WEB_SERVER.id, WEB_PORT),
    connectionOf("arrowweb1", fromInstance(WEB_SERVER.id), DATABASE_SERVER.id, DATABASE_PORT),
  ],
};

const placedConfiguration = (edit: PlacementEdit): PrivateDatabaseConfiguration => {
  assert.ok(edit.placed, edit.placed ? "" : `断られました: ${edit.reason}`);
  return edit.configuration;
};

const reasonOf = (edit: { placed: boolean } & Partial<{ reason: string }>): string => {
  assert.ok(!edit.placed, "置けてしまいました");
  return edit.reason ?? "";
};

test("インターネットの印は構成図に一つだけ置け、枠の中には置けない", () => {
  const placed = placedConfiguration(
    placeElement(PRIVATE_DATABASE_CONFIGURATION, NEW_ID, "internet", OUTSIDE_EVERY_FRAME),
  );

  assert.deepEqual(placed.internet, {
    position: {
      x: OUTSIDE_EVERY_FRAME.x - INTERNET_MARK_SIZE.width / 2,
      y: OUTSIDE_EVERY_FRAME.y - INTERNET_MARK_SIZE.height / 2,
    },
  });
  assert.deepEqual(placed.elements, PRIVATE_DATABASE_CONFIGURATION.elements);
  assert.equal(
    reasonOf(placeElement(placed, NEW_ID, "internet", OUTSIDE_EVERY_FRAME)),
    "インターネットは構成図に一つだけ置けます",
  );
  assert.equal(
    reasonOf(placeElement(PRIVATE_DATABASE_CONFIGURATION, NEW_ID, "internet", IN_MAIN_VPC)),
    "インターネットは VPC の外に置きます",
  );
});

test("インターネットの印は動かせるが、枠の中へは動かせず、構成図の左上より外へは出ない", () => {
  const moved = placedConfiguration(
    moveElement(WITH_INTERNET, INTERNET_MARK_ID, { x: 40, y: 25 }, OUTSIDE_EVERY_FRAME),
  );

  assert.deepEqual(moved.internet, { position: { x: 40, y: 25 } });
  assert.deepEqual(
    placedConfiguration(
      moveElement(WITH_INTERNET, INTERNET_MARK_ID, { x: -80, y: -80 }, OUTSIDE_EVERY_FRAME),
    ).internet,
    { position: { x: 0, y: 0 } },
  );
  assert.equal(
    reasonOf(moveElement(WITH_INTERNET, INTERNET_MARK_ID, NO_MOVE, IN_MAIN_VPC)),
    "インターネットは VPC の外に置きます",
  );
  // 印が無ければ動かすものも無い
  assert.deepEqual(
    placedConfiguration(
      moveElement(PRIVATE_DATABASE_CONFIGURATION, INTERNET_MARK_ID, NO_MOVE, OUTSIDE_EVERY_FRAME),
    ),
    PRIVATE_DATABASE_CONFIGURATION,
  );
});

test("インターネットの印を外すと、インターネットからの矢印だけが外れる", () => {
  const removed = removeInternet(WITH_ARROWS);

  assert.equal(removed.internet, null);
  assert.deepEqual(
    removed.connections.map(({ id }) => id),
    ["arrowweb1"],
  );
  assert.ok(privateDatabaseConfigurationSchema.safeParse(removed).success);
});

test("EC2 を外すと、その EC2 に関わる矢印も外れる", () => {
  const removed = removeElement(WITH_ARROWS, WEB_SERVER.id);

  assert.deepEqual(removed.connections, []);
  assert.deepEqual(removed.internet, INTERNET);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(removed).success);
});

test("矢印の端は、構成図の中で指した ID から送り元と送り先に直る", () => {
  assert.deepEqual(arrowEndsOf(WITH_INTERNET, INTERNET_MARK_ID, DATABASE_SERVER.id), {
    placed: true,
    ends: { from: FROM_INTERNET, to: DATABASE_SERVER.id },
  });
  assert.deepEqual(arrowEndsOf(WITH_INTERNET, WEB_SERVER.id, DATABASE_SERVER.id), {
    placed: true,
    ends: { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id },
  });
  assert.equal(sourceNodeIdOf(FROM_INTERNET), INTERNET_MARK_ID);
  assert.equal(sourceNodeIdOf(fromInstance(WEB_SERVER.id)), WEB_SERVER.id);
});

test("自分への矢印、EC2 以外への矢印、置いていないインターネットからの矢印は、理由を示して断る", () => {
  assert.equal(
    reasonOf(arrowEndsOf(WITH_INTERNET, WEB_SERVER.id, WEB_SERVER.id)),
    "EC2 インスタンスから自分へは矢印を引けません",
  );
  for (const target of [INTERNET_MARK_ID, MAIN_VPC.id, PUBLIC_SUBNET.id, "missing1", ""]) {
    assert.equal(
      reasonOf(arrowEndsOf(WITH_INTERNET, WEB_SERVER.id, target)),
      "矢印の先は EC2 インスタンスにします",
      target,
    );
  }
  for (const source of [MAIN_VPC.id, PUBLIC_SUBNET.id, "missing1", ""]) {
    assert.equal(
      reasonOf(arrowEndsOf(WITH_INTERNET, source, DATABASE_SERVER.id)),
      "矢印の元は EC2 インスタンスかインターネットにします",
      source,
    );
  }
  assert.equal(
    reasonOf(arrowEndsOf(PRIVATE_DATABASE_CONFIGURATION, INTERNET_MARK_ID, WEB_SERVER.id)),
    "インターネットを置いてから、インターネットからの矢印を引きます",
  );
});

test("矢印を引くとポートつきの接続が増え、送り元・送り先・ポートが同じものは断る", () => {
  const drawn = placedConfiguration(
    connectElements(WITH_INTERNET, NEW_ID, INTERNET_MARK_ID, WEB_SERVER.id, WEB_PORT),
  );

  assert.deepEqual(drawn.connections, [
    { id: NEW_ID, from: FROM_INTERNET, to: WEB_SERVER.id, port: WEB_PORT },
  ]);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(drawn).success);
  assert.equal(
    reasonOf(connectElements(drawn, "arrow002", INTERNET_MARK_ID, WEB_SERVER.id, WEB_PORT)),
    `同じ送り元・送り先で、ポート ${WEB_PORT} の矢印はすでにあります`,
  );
  // ポートが違えば、同じ送り元・送り先でも引ける
  const second = placedConfiguration(
    connectElements(drawn, "arrow002", INTERNET_MARK_ID, WEB_SERVER.id, 443),
  );
  assert.equal(second.connections.length, 2);
  assert.ok(privateDatabaseConfigurationSchema.safeParse(second).success);
  assert.deepEqual(removeConnection(second, "arrow002").connections, drawn.connections);
  assert.deepEqual(removeConnection(second, "missing1"), second);
});

test("パブリック IP は EC2 ごとに切り替わり、ほかの要素は変わらない", () => {
  const switched = setPublicIp(PRIVATE_DATABASE_CONFIGURATION, WEB_SERVER.id, true);

  assert.deepEqual(
    switched.elements.filter((element) => element.kind === "ec2Instance").map((e) => e.publicIp),
    [true, false],
  );
  assert.ok(privateDatabaseConfigurationSchema.safeParse(switched).success);
  assert.deepEqual(setPublicIp(switched, WEB_SERVER.id, false), PRIVATE_DATABASE_CONFIGURATION);
  assert.deepEqual(
    setPublicIp(PRIVATE_DATABASE_CONFIGURATION, MAIN_VPC.id, true),
    PRIVATE_DATABASE_CONFIGURATION,
  );
  assert.deepEqual(
    setPublicIp(PRIVATE_DATABASE_CONFIGURATION, "missing1", true),
    PRIVATE_DATABASE_CONFIGURATION,
  );
});

test("ポートは 1 から 65535 までの整数だけ受け取る", () => {
  assert.deepEqual(portFromText("80"), { placed: true, port: 80 });
  assert.deepEqual(portFromText(" 443 "), { placed: true, port: 443 });
  assert.deepEqual(portFromText("1"), { placed: true, port: 1 });
  assert.deepEqual(portFromText("65535"), { placed: true, port: 65535 });
  for (const text of ["", " ", "0", "-1", "65536", "80.5", "abc", "８０", "1e999"]) {
    assert.equal(
      reasonOf(portFromText(text)),
      "ポートは 1 から 65535 までの整数で指定します",
      JSON.stringify(text),
    );
  }
});

test("矢印の端になる箱は EC2 とインターネットの印だけで、構成図は印まで収まる広さになる", () => {
  assert.deepEqual(arrowBoxOf(WITH_INTERNET, INTERNET_MARK_ID), internetBoundsOf(INTERNET));
  assert.deepEqual(arrowBoxOf(WITH_INTERNET, WEB_SERVER.id), {
    ...WEB_SERVER.position,
    ...INSTANCE_CARD_SIZE,
  });
  for (const nodeId of [MAIN_VPC.id, PUBLIC_SUBNET.id, "missing1"]) {
    assert.equal(arrowBoxOf(WITH_INTERNET, nodeId), undefined, nodeId);
  }
  assert.equal(arrowBoxOf(PRIVATE_DATABASE_CONFIGURATION, INTERNET_MARK_ID), undefined);

  const farInternet = { position: { x: 900, y: 700 } };
  const size = canvasSizeOf({ ...PRIVATE_DATABASE_CONFIGURATION, internet: farInternet });
  assert.ok(size.width > farInternet.position.x + INTERNET_MARK_SIZE.width);
  assert.ok(size.height > farInternet.position.y + INTERNET_MARK_SIZE.height);
});
