import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../src/domain/worldBoss/configurationEditing.ts";
import {
  configurationProblemSchema,
  resolveConfiguration,
  type ConfigurationProblem,
} from "../src/domain/worldBoss/configurationResolution.ts";
import {
  isSameWorldBossConfiguration,
  snapshotConfiguration,
  worldBossConfigurationSnapshotSchema,
} from "../src/domain/worldBoss/configurationSnapshot.ts";
import { REFERENCE_SYNC_CONFIGURATION } from "../src/domain/worldBoss/referenceConfigurations.ts";
import { storageBindingOf } from "../src/domain/worldBoss/storageBinding.ts";
import {
  AOI,
  connected,
  NOTIFIER,
  RECEPTION,
  REN,
  withoutConnectionBetween,
  withResource,
  WORKER,
} from "./world_boss_configuration_fixtures.ts";

const TABLE = "bosstable";
const QUEUE = "queue001";

const problemsOf = (configuration: WorldBossConfiguration): ConfigurationProblem[] => {
  const resolution = resolveConfiguration(snapshotConfiguration(configuration));
  assert.equal(resolution.status, "unresolved");
  resolution.problems.forEach((problem) => configurationProblemSchema.parse(problem));
  return resolution.problems;
};

const REFERENCE_ASYNC_SHAPE = connected(
  connected(
    connected(
      withoutConnectionBetween(
        withResource(REFERENCE_SYNC_CONFIGURATION, QUEUE, "sqsQueue"),
        RECEPTION,
        TABLE,
      ),
      "line0001",
      { sourceNodeId: RECEPTION, targetNodeId: QUEUE, operation: "storeAcceptedAttack" },
    ),
    "line0002",
    { sourceNodeId: QUEUE, targetNodeId: WORKER, operation: "receiveStoredAttack" },
  ),
  "line0003",
  { sourceNodeId: WORKER, targetNodeId: TABLE, operation: "updateHpConditionally" },
);

test("参照の同期構成は、受付が図上のテーブルを更新する同期の実行として解決される", () => {
  assert.deepEqual(resolveConfiguration(snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION)), {
    status: "resolved",
    execution: { mode: "sync", receptionNodeId: RECEPTION, tableNodeId: TABLE },
  });
});

test("使わない部品が図に置かれていても、同期構成として解決される", () => {
  const withIdleQueue = withResource(REFERENCE_SYNC_CONFIGURATION, QUEUE, "sqsQueue");

  assert.equal(resolveConfiguration(snapshotConfiguration(withIdleQueue)).status, "resolved");
});

test("参照の同期構成から線を 1 本ずつ外すと、その線が出るはずの端点が示される", () => {
  const cases: [string, string, string, RegExp][] = [
    [AOI, RECEPTION, AOI, /「アオイの端末」から「受付」への「攻撃を送る」がありません/],
    [REN, RECEPTION, REN, /「レンの端末」から「受付」への「攻撃を送る」がありません/],
    [
      RECEPTION,
      TABLE,
      RECEPTION,
      /「受付」から「DynamoDB テーブル」への「HP を条件付き更新」がありません$/,
    ],
  ];

  for (const [sourceNodeId, targetNodeId, endpointNodeId, message] of cases) {
    const problems = problemsOf(
      withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, sourceNodeId, targetNodeId),
    );

    assert.equal(problems.length, 1, sourceNodeId);
    assert.equal(problems[0]?.kind, "missingConnection");
    assert.equal(problems[0]?.nodeId, endpointNodeId);
    assert.match(problems[0]?.message ?? "", message);
  }
});

test("線が 1 本も無い構成は、端末 2 台と受付のすべてが示され、テーブルを置くよう案内する", () => {
  const problems = problemsOf(INITIAL_CONFIGURATION);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [
      ["missingConnection", AOI],
      ["missingConnection", REN],
      ["missingConnection", RECEPTION],
    ],
  );
  assert.match(problems[2]?.message ?? "", /パレットから「DynamoDB テーブル」を置いてつなぎます/);
});

test("受付が複数のテーブルを更新する構成は、受付を示して解決しない", () => {
  const twoTables = connected(
    withResource(REFERENCE_SYNC_CONFIGURATION, "table002", "dynamoDbTable"),
    "line0001",
    { sourceNodeId: RECEPTION, targetNodeId: "table002", operation: "updateHpConditionally" },
  );

  const problems = problemsOf(twoTables);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["ambiguousConnection", RECEPTION]],
  );
});

test("キューとワーカーを通す構成は、線ごとに「この版ではまだ実行できない」と理由を示す", () => {
  const problems = problemsOf(REFERENCE_ASYNC_SHAPE);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [
      ["notExecutableYet", QUEUE],
      ["notExecutableYet", RECEPTION],
      ["notExecutableYet", WORKER],
    ],
  );
  for (const problem of problems) {
    assert.match(
      problem.message,
      /この版ではまだ実行できません（キューと集計ワーカーを通す非同期の構成は未対応）/,
    );
  }
  assert.match(
    problems[1]?.message ?? "",
    /「受付」から「attack-queue-1」への「受理した攻撃を格納」/,
  );
});

test("同期構成に通知や読直しの線を足すと、その線の始点を示して解決しない", () => {
  const withNotification = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
    sourceNodeId: NOTIFIER,
    targetNodeId: AOI,
    operation: "notifyConfirmedState",
  });
  const withReread = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
    sourceNodeId: REN,
    targetNodeId: TABLE,
    operation: "readConfirmedState",
  });

  assert.deepEqual(
    [withNotification, withReread].map((configuration) =>
      problemsOf(configuration).map((problem) => [problem.kind, problem.nodeId]),
    ),
    [[["notExecutableYet", NOTIFIER]], [["notExecutableYet", REN]]],
  );
  assert.match(
    problemsOf(withNotification)[0]?.message ?? "",
    /端末への通知と読直しの選択は未対応/,
  );
});

test("欠けた線と、まだ実行できない線は、同じ一覧に並ぶ", () => {
  const problems = problemsOf(withoutConnectionBetween(REFERENCE_ASYNC_SHAPE, AOI, RECEPTION));

  assert.deepEqual(
    problems.map((problem) => problem.kind),
    ["missingConnection", "notExecutableYet", "notExecutableYet", "notExecutableYet"],
  );
});

test("ローカル処理部品が欠けた構成の解決は、どの部品が無いかを含むエラーになる", () => {
  assert.throws(() => resolveConfiguration({ nodes: [], connections: [] }), /「受付」がありません/);
});

test("スナップショットは座標と線の ID を含まず、要素の並び順によらない", () => {
  const snapshot = snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION);
  const shuffled: WorldBossConfiguration = {
    nodes: REFERENCE_SYNC_CONFIGURATION.nodes
      .toReversed()
      .map((node) => ({ ...node, position: { x: 999, y: 5 } })),
    connections: REFERENCE_SYNC_CONFIGURATION.connections
      .toReversed()
      .map((connection, index) => ({ ...connection, id: `renamed${index}` })),
  };

  assert.deepEqual(Object.keys(snapshot.nodes[0] ?? {}).toSorted(), ["id", "kind", "label"]);
  assert.deepEqual(Object.keys(snapshot.connections[0] ?? {}).toSorted(), [
    "operation",
    "sourceNodeId",
    "targetNodeId",
  ]);
  assert.deepEqual(worldBossConfigurationSnapshotSchema.parse(snapshot), snapshot);
  assert.ok(isSameWorldBossConfiguration(snapshot, snapshotConfiguration(shuffled)));
});

test("線、部品、名前のどれかが違えば、別の構成と判定する", () => {
  const reference = snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION);
  const changed: WorldBossConfiguration[] = [
    withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, AOI, RECEPTION),
    withResource(REFERENCE_SYNC_CONFIGURATION, QUEUE, "sqsQueue"),
    {
      ...REFERENCE_SYNC_CONFIGURATION,
      nodes: REFERENCE_SYNC_CONFIGURATION.nodes.map((node) =>
        node.id === TABLE ? { ...node, label: "renamed" } : node,
      ),
    },
    connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
      sourceNodeId: AOI,
      targetNodeId: TABLE,
      operation: "readConfirmedState",
    }),
  ];

  for (const configuration of changed) {
    assert.equal(
      isSameWorldBossConfiguration(reference, snapshotConfiguration(configuration)),
      false,
    );
  }
});

test("定義に合わないスナップショットは読めない", () => {
  const snapshot = snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION);
  const [firstConnection] = snapshot.connections;
  assert.ok(firstConnection !== undefined);
  const invalid: unknown[] = [
    null,
    { nodes: [], connections: [] },
    { ...snapshot, nodes: snapshot.nodes.slice(1) },
    { ...snapshot, connections: [...snapshot.connections, firstConnection] },
    { ...snapshot, connections: [{ ...firstConnection, targetNodeId: "missing1" }] },
  ];

  for (const candidate of invalid) {
    assert.equal(worldBossConfigurationSnapshotSchema.safeParse(candidate).success, false);
  }
});

test("図上のテーブルは、教材の固定のテーブルの、その実行ID の範囲に対応する", () => {
  const resolution = resolveConfiguration(snapshotConfiguration(REFERENCE_SYNC_CONFIGURATION));
  assert.equal(resolution.status, "resolved");

  assert.deepEqual(storageBindingOf(resolution.execution, "run-1"), {
    tableNodeId: TABLE,
    tableName: "kumuzu-world-boss",
    runId: "run-1",
  });
});
