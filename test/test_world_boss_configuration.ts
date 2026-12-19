import assert from "node:assert/strict";
import { test } from "node:test";
import {
  awsResourceKindSchema,
  componentKindSchema,
  localComponentKindSchema,
} from "../src/domain/worldBoss/component.ts";
import {
  worldBossConfigurationSchema,
  type WorldBossConfiguration,
} from "../src/domain/worldBoss/configuration.ts";
import {
  judgeConfigurationConnection,
  operationsBetween,
  refusalBetween,
} from "../src/domain/worldBoss/configurationConnectionRules.ts";
import {
  addResource,
  connectComponents,
  disconnectComponents,
  INITIAL_CONFIGURATION,
  moveComponent,
  removeResource,
  renameResource,
} from "../src/domain/worldBoss/configurationEditing.ts";
import { referenceConfigurationSchema } from "../src/domain/worldBoss/experimentExpectation.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_CONFIGURATIONS,
  REFERENCE_SYNC_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  AOI,
  connected,
  NOTIFIER,
  RECEPTION,
  REN,
  withResource,
  WORKER,
} from "./world_boss_configuration_fixtures.ts";

const TABLE = "table001";
const QUEUE = "queue001";
const WITH_RESOURCES = withResource(
  withResource(INITIAL_CONFIGURATION, TABLE, "dynamoDbTable"),
  QUEUE,
  "sqsQueue",
);

const isValid = (configuration: unknown): boolean =>
  worldBossConfigurationSchema.safeParse(configuration).success;

test("最初の構成には、ローカル処理部品が種別ごとに 1 個あり、線は無い", () => {
  assert.deepEqual(
    INITIAL_CONFIGURATION.nodes.map((node) => node.kind).toSorted(),
    localComponentKindSchema.options.toSorted(),
  );
  assert.deepEqual(INITIAL_CONFIGURATION.connections, []);
  assert.ok(isValid(INITIAL_CONFIGURATION));
});

test("参照の同期構成と非同期構成は、契約の名前で読み込め、定義に合う", () => {
  assert.equal(REFERENCE_CONFIGURATIONS.referenceSync, REFERENCE_SYNC_CONFIGURATION);
  assert.equal(REFERENCE_CONFIGURATIONS.referenceAsync, REFERENCE_ASYNC_CONFIGURATION);
  assert.deepEqual(Object.keys(REFERENCE_CONFIGURATIONS), referenceConfigurationSchema.options);
  assert.ok(isValid(REFERENCE_SYNC_CONFIGURATION));
  assert.ok(isValid(REFERENCE_ASYNC_CONFIGURATION));
});

test("参照の非同期構成は、同期構成の部品にキューを足し、部品どうしが重ならない", () => {
  const positions = REFERENCE_ASYNC_CONFIGURATION.nodes.map(
    ({ position }) => `${position.x},${position.y}`,
  );

  assert.deepEqual(
    REFERENCE_ASYNC_CONFIGURATION.nodes.map((node) => node.kind).toSorted(),
    [...REFERENCE_SYNC_CONFIGURATION.nodes.map((node) => node.kind), "sqsQueue"].toSorted(),
  );
  assert.equal(new Set(positions).size, positions.length);
});

test("操作は、決まった端点の組にだけ引ける", () => {
  const drawable = componentKindSchema.options.flatMap((sourceKind) =>
    componentKindSchema.options.flatMap((targetKind) =>
      operationsBetween(sourceKind, targetKind).map(
        (operation) => `${sourceKind}>${targetKind}:${operation}`,
      ),
    ),
  );

  assert.deepEqual(drawable.toSorted(), [
    "aoiTerminal>dynamoDbTable:readConfirmedState",
    "aoiTerminal>reception:sendAttack",
    "notifier>aoiTerminal:notifyConfirmedState",
    "notifier>renTerminal:notifyConfirmedState",
    "reception>dynamoDbTable:updateHpConditionally",
    "reception>notifier:handOverConfirmedState",
    "reception>sqsQueue:storeAcceptedAttack",
    "renTerminal>dynamoDbTable:readConfirmedState",
    "renTerminal>reception:sendAttack",
    "sqsQueue>tallyWorker:receiveStoredAttack",
    "tallyWorker>dynamoDbTable:updateHpConditionally",
    "tallyWorker>notifier:handOverConfirmedState",
  ]);
});

test("引けない組には理由を返す：向きが逆、操作を受ける側から、引ける先の案内", () => {
  assert.match(
    refusalBetween("reception", "aoiTerminal"),
    /向きが逆です。「アオイの端末」から「Lambda（受付）」へ「攻撃を送る」/,
  );
  assert.match(
    refusalBetween("dynamoDbTable", "sqsQueue"),
    /「DynamoDB テーブル」は操作を受ける側/,
  );
  assert.match(
    refusalBetween("aoiTerminal", "sqsQueue"),
    /「アオイの端末」から引けるのは、「Lambda（受付）」への「攻撃を送る」、「DynamoDB テーブル」への「確定状態を読み直す」です/,
  );
  assert.match(
    refusalBetween("reception", "tallyWorker"),
    /「SQS キュー」への「受理した攻撃を格納」/,
  );
});

test("図に無い端点、同じ要素どうしは接続できない", () => {
  const { nodes } = WITH_RESOURCES;

  assert.deepEqual(judgeConfigurationConnection(nodes, AOI, RECEPTION), {
    allowed: true,
    operations: ["sendAttack"],
  });
  assert.deepEqual(judgeConfigurationConnection(nodes, AOI, "missing1"), {
    allowed: false,
    reason: "始点または終点が図にありません",
  });
  assert.deepEqual(judgeConfigurationConnection(nodes, "missing1", RECEPTION), {
    allowed: false,
    reason: "始点または終点が図にありません",
  });
  assert.deepEqual(judgeConfigurationConnection(nodes, AOI, AOI), {
    allowed: false,
    reason: "同じ要素どうしは接続できません",
  });
  assert.deepEqual(judgeConfigurationConnection([], AOI, RECEPTION).allowed, false);
});

test("AWS リソースを置くと、既定の名前が重ならず、同じ列で位置が重ならない", () => {
  const twoTables = addResource(WITH_RESOURCES, "table002", "dynamoDbTable");
  const tables = twoTables.nodes.filter((node) => node.kind === "dynamoDbTable");

  assert.deepEqual(
    tables.map((node) => node.label),
    ["boss-table-1", "boss-table-2"],
  );
  assert.equal(
    new Set(twoTables.nodes.map((node) => JSON.stringify(node.position))).size,
    twoTables.nodes.length,
  );
  assert.ok(isValid(twoTables));
});

test("線を引くと操作名が付き、同じ線は二重に引けず、規則に無い操作は引けない", () => {
  const added = {
    sourceNodeId: RECEPTION,
    targetNodeId: TABLE,
    operation: "updateHpConditionally",
  };
  const once = connected(WITH_RESOURCES, "line0001", {
    sourceNodeId: RECEPTION,
    targetNodeId: TABLE,
    operation: "updateHpConditionally",
  });

  assert.deepEqual(once.connections, [{ id: "line0001", ...added }]);
  assert.deepEqual(
    connectComponents(once, "line0002", {
      sourceNodeId: RECEPTION,
      targetNodeId: TABLE,
      operation: "updateHpConditionally",
    }),
    { connected: false, reason: "すでに接続されています" },
  );
  assert.deepEqual(
    connectComponents(WITH_RESOURCES, "line0003", {
      sourceNodeId: RECEPTION,
      targetNodeId: TABLE,
      operation: "sendAttack",
    }),
    { connected: false, reason: "この端点の組に「攻撃を送る」は引けません" },
  );
  const refused = connectComponents(WITH_RESOURCES, "line0004", {
    sourceNodeId: TABLE,
    targetNodeId: RECEPTION,
    operation: "updateHpConditionally",
  });
  assert.equal(refused.connected, false);
});

test("線を外すとその線だけが消え、知らない線の ID では何も変わらない", () => {
  const withLine = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
    sourceNodeId: AOI,
    targetNodeId: "bosstable",
    operation: "readConfirmedState",
  });

  assert.deepEqual(disconnectComponents(withLine, "line0001"), REFERENCE_SYNC_CONFIGURATION);
  assert.deepEqual(disconnectComponents(withLine, "unknown1"), withLine);
});

test("AWS リソースは名前を変えられ、外すとつながる線も消える。ローカル処理部品は変えられない", () => {
  const renamed = renameResource(REFERENCE_SYNC_CONFIGURATION, "bosstable", "  boss  ");
  const removed = removeResource(REFERENCE_SYNC_CONFIGURATION, "bosstable");

  assert.equal(renamed.nodes.find((node) => node.id === "bosstable")?.label, "boss");
  assert.deepEqual(
    removed.nodes.map((node) => node.id),
    INITIAL_CONFIGURATION.nodes.map((node) => node.id),
  );
  assert.deepEqual(
    removed.connections.map((connection) => connection.sourceNodeId),
    [AOI, REN],
  );
  for (const localId of [AOI, REN, RECEPTION, WORKER, NOTIFIER]) {
    assert.equal(
      renameResource(REFERENCE_SYNC_CONFIGURATION, localId, "x"),
      REFERENCE_SYNC_CONFIGURATION,
    );
    assert.equal(
      removeResource(REFERENCE_SYNC_CONFIGURATION, localId),
      REFERENCE_SYNC_CONFIGURATION,
    );
  }
  assert.equal(
    removeResource(REFERENCE_SYNC_CONFIGURATION, "unknown1"),
    REFERENCE_SYNC_CONFIGURATION,
  );
});

test("部品を動かすと座標だけが変わり、負の座標にはならない", () => {
  const moved = moveComponent(REFERENCE_SYNC_CONFIGURATION, RECEPTION, { x: -10, y: 77 });

  assert.deepEqual(moved.nodes.find((node) => node.id === RECEPTION)?.position, { x: 0, y: 77 });
  assert.deepEqual(moved.connections, REFERENCE_SYNC_CONFIGURATION.connections);
});

test("定義に合わない構成は読めない", () => {
  const reference = REFERENCE_SYNC_CONFIGURATION;
  const [firstNode] = reference.nodes;
  const [firstConnection] = reference.connections;
  assert.ok(firstNode !== undefined && firstConnection !== undefined);
  const invalid: [string, unknown][] = [
    ["null", null],
    ["空", {}],
    ["ローカル処理部品が無い", { nodes: [], connections: [] }],
    ["ローカル処理部品が欠けている", { ...reference, nodes: reference.nodes.slice(1) }],
    [
      "ローカル処理部品が重複",
      { ...reference, nodes: [...reference.nodes, { ...firstNode, id: "copy0001" }] },
    ],
    ["要素の ID が重複", { ...reference, nodes: [...reference.nodes, { ...firstNode }] }],
    [
      "知らない種別",
      {
        ...reference,
        nodes: [...reference.nodes, { ...firstNode, id: "copy0001", kind: "lambda" }],
      },
    ],
    [
      "端点が図に無い",
      { ...reference, connections: [{ ...firstConnection, targetNodeId: "missing1" }] },
    ],
    [
      "知らない操作",
      { ...reference, connections: [{ ...firstConnection, operation: "teleport" }] },
    ],
    [
      "規則に無い向き",
      {
        ...reference,
        connections: [{ ...firstConnection, sourceNodeId: RECEPTION, targetNodeId: AOI }],
      },
    ],
    [
      "同じ線が重複",
      {
        ...reference,
        connections: [...reference.connections, { ...firstConnection, id: "copy0001" }],
      },
    ],
    [
      "座標が無い",
      { ...reference, nodes: reference.nodes.map((node) => ({ ...node, position: undefined })) },
    ],
  ];

  for (const [name, configuration] of invalid) {
    assert.equal(isValid(configuration), false, name);
  }
});

test("パレットの候補は DynamoDB テーブルと SQS キュー", () => {
  assert.deepEqual(awsResourceKindSchema.options, ["dynamoDbTable", "sqsQueue"]);
  const queueOnly: WorldBossConfiguration = withResource(INITIAL_CONFIGURATION, QUEUE, "sqsQueue");
  assert.equal(queueOnly.nodes.at(-1)?.label, "attack-queue-1");
});
