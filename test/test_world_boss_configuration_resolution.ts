import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorldBossConfiguration } from "../src/domain/worldBoss/configuration.ts";
import { INITIAL_CONFIGURATION } from "../src/domain/worldBoss/configurationEditing.ts";
import {
  configurationProblemSchema,
  EXECUTION_MODE_SUMMARY,
  resolveConfiguration,
  type ConfigurationProblem,
} from "../src/domain/worldBoss/configurationResolution.ts";
import {
  isSameWorldBossConfiguration,
  snapshotConfiguration,
  worldBossConfigurationSnapshotSchema,
} from "../src/domain/worldBoss/configurationSnapshot.ts";
import type { NewConnection } from "../src/domain/worldBoss/configurationEditing.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_SYNC_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  attackQueueNameOf,
  isSqsQueueName,
  queueBindingOf,
  storageBindingOf,
} from "../src/domain/worldBoss/storageBinding.ts";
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
const ASYNC_QUEUE = "attackqueue";

const problemsOf = (configuration: WorldBossConfiguration): ConfigurationProblem[] => {
  const resolution = resolveConfiguration(snapshotConfiguration(configuration));
  assert.equal(resolution.status, "unresolved");
  resolution.problems.forEach((problem) => configurationProblemSchema.parse(problem));
  return resolution.problems;
};

const resolutionOf = (configuration: WorldBossConfiguration) =>
  resolveConfiguration(snapshotConfiguration(configuration));

const endpointsOf = (configuration: WorldBossConfiguration): [string, string][] =>
  problemsOf(configuration).map((problem) => [problem.kind, problem.nodeId]);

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

test("参照の非同期構成は、キューと集計ワーカーを通す非同期の実行として解決される", () => {
  assert.deepEqual(resolutionOf(REFERENCE_ASYNC_CONFIGURATION), {
    status: "resolved",
    execution: {
      mode: "async",
      receptionNodeId: RECEPTION,
      queueNodeId: ASYNC_QUEUE,
      workerNodeId: WORKER,
      tableNodeId: TABLE,
    },
  });
});

test("参照の非同期構成から線を 1 本ずつ外すと、その線が出るはずの端点が示される", () => {
  const cases: [string, string, string, RegExp][] = [
    [AOI, RECEPTION, AOI, /「アオイの端末」から「受付」への「攻撃を送る」がありません/],
    [REN, RECEPTION, REN, /「レンの端末」から「受付」への「攻撃を送る」がありません/],
    [
      RECEPTION,
      ASYNC_QUEUE,
      RECEPTION,
      /「受付」から「SQS キュー」への「受理した攻撃を格納」がありません$/,
    ],
    [
      ASYNC_QUEUE,
      WORKER,
      ASYNC_QUEUE,
      /「attack-queue」から「集計ワーカー」への「格納された攻撃を受信」がありません$/,
    ],
    [
      WORKER,
      TABLE,
      WORKER,
      /「集計ワーカー」から「DynamoDB テーブル」への「HP を条件付き更新」がありません$/,
    ],
  ];

  for (const [sourceNodeId, targetNodeId, endpointNodeId, message] of cases) {
    const problems = problemsOf(
      withoutConnectionBetween(REFERENCE_ASYNC_CONFIGURATION, sourceNodeId, targetNodeId),
    );

    assert.equal(problems.length, 1, sourceNodeId);
    assert.equal(problems[0]?.kind, "missingConnection");
    assert.equal(problems[0]?.nodeId, endpointNodeId);
    assert.match(problems[0]?.message ?? "", message);
  }
});

test("非同期の線が 1 本だけの構成は、残りの線が出るはずの端点をすべて示す", () => {
  const onlyUpdate = connected(
    withoutConnectionBetween(REFERENCE_SYNC_CONFIGURATION, RECEPTION, TABLE),
    "line0001",
    { sourceNodeId: WORKER, targetNodeId: TABLE, operation: "updateHpConditionally" },
  );

  const problems = problemsOf(onlyUpdate);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [
      ["missingConnection", RECEPTION],
      ["missingConnection", WORKER],
    ],
  );
  assert.match(problems[0]?.message ?? "", /パレットから「SQS キュー」を置いてつなぎます$/);
  assert.match(
    problems[1]?.message ?? "",
    /「SQS キュー」から「集計ワーカー」への「格納された攻撃を受信」がありません$/,
  );
});

test("同期の線と非同期の線の両方がある構成は、受付を示して理由つきで解決しない", () => {
  const asyncLines: NewConnection[] = [
    { sourceNodeId: RECEPTION, targetNodeId: QUEUE, operation: "storeAcceptedAttack" },
    { sourceNodeId: QUEUE, targetNodeId: WORKER, operation: "receiveStoredAttack" },
    { sourceNodeId: WORKER, targetNodeId: TABLE, operation: "updateHpConditionally" },
  ];
  const withQueue = withResource(REFERENCE_SYNC_CONFIGURATION, QUEUE, "sqsQueue");

  for (const line of asyncLines) {
    const problems = problemsOf(connected(withQueue, "line0001", line));

    assert.deepEqual(
      problems.map((problem) => [problem.kind, problem.nodeId]),
      [["ambiguousConnection", RECEPTION]],
      line.operation,
    );
    assert.match(problems[0]?.message ?? "", /同期の線と、.*非同期の線の両方があります/);
  }
});

test("受付が複数のキューへ格納する構成は、受付を示して解決しない", () => {
  const twoQueues = connected(
    withResource(REFERENCE_ASYNC_CONFIGURATION, QUEUE, "sqsQueue"),
    "line0001",
    { sourceNodeId: RECEPTION, targetNodeId: QUEUE, operation: "storeAcceptedAttack" },
  );

  const problems = problemsOf(twoQueues);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["ambiguousConnection", RECEPTION]],
  );
  assert.match(problems[0]?.message ?? "", /受理した攻撃を格納するキューは 1 個にします/);
});

test("集計ワーカーが複数のキューから受信する構成は、集計ワーカーを示して解決しない", () => {
  const twoSources = connected(
    withResource(REFERENCE_ASYNC_CONFIGURATION, QUEUE, "sqsQueue"),
    "line0001",
    { sourceNodeId: QUEUE, targetNodeId: WORKER, operation: "receiveStoredAttack" },
  );

  assert.deepEqual(endpointsOf(twoSources), [["ambiguousConnection", WORKER]]);
});

test("受付が格納するキューと集計ワーカーが読むキューが違う構成は、格納先のキューを示す", () => {
  const otherQueue = connected(
    withoutConnectionBetween(
      withResource(REFERENCE_ASYNC_CONFIGURATION, QUEUE, "sqsQueue"),
      ASYNC_QUEUE,
      WORKER,
    ),
    "line0001",
    { sourceNodeId: QUEUE, targetNodeId: WORKER, operation: "receiveStoredAttack" },
  );

  const problems = problemsOf(otherQueue);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["missingConnection", ASYNC_QUEUE]],
  );
  assert.match(
    problems[0]?.message ?? "",
    /「集計ワーカー」は「attack-queue-1」から受信しています/,
  );
});

test("集計ワーカーが複数のテーブルを更新する構成は、集計ワーカーを示して解決しない", () => {
  const twoTables = connected(
    withResource(REFERENCE_ASYNC_CONFIGURATION, "table002", "dynamoDbTable"),
    "line0001",
    { sourceNodeId: WORKER, targetNodeId: "table002", operation: "updateHpConditionally" },
  );

  assert.deepEqual(endpointsOf(twoTables), [["ambiguousConnection", WORKER]]);
});

test("線につながっていないキューが余分に置かれていても、非同期構成として解決される", () => {
  const withIdleQueue = withResource(REFERENCE_ASYNC_CONFIGURATION, QUEUE, "sqsQueue");

  assert.equal(resolutionOf(withIdleQueue).status, "resolved");
});

test("実行の形ごとに、図がどう実行されるかの説明がある", () => {
  assert.match(EXECUTION_MODE_SUMMARY.sync, /同期の構成として実行できます/);
  assert.match(
    EXECUTION_MODE_SUMMARY.async,
    /非同期の構成として実行できます（受付はキューへの登録で応答し、集計ワーカーが確定します）/,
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
  const problems = problemsOf(
    connected(withoutConnectionBetween(REFERENCE_ASYNC_CONFIGURATION, AOI, RECEPTION), "line0001", {
      sourceNodeId: NOTIFIER,
      targetNodeId: AOI,
      operation: "notifyConfirmedState",
    }),
  );

  assert.deepEqual(
    problems.map((problem) => problem.kind),
    ["missingConnection", "notExecutableYet"],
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

test("図上のキューは、実行ID を名前に含む、その実行だけのキューに対応する", () => {
  const resolution = resolutionOf(REFERENCE_ASYNC_CONFIGURATION);
  assert.equal(resolution.status, "resolved");

  assert.deepEqual(queueBindingOf(resolution.execution, "run-1"), {
    queueNodeId: ASYNC_QUEUE,
    queueName: "kumuzu-world-boss-run-1",
  });
  assert.equal(storageBindingOf(resolution.execution, "run-1").tableNodeId, TABLE);
  assert.notEqual(attackQueueNameOf("run-1"), attackQueueNameOf("run-2"));
});

test("同期の構成には、対応するキューが無い", () => {
  const resolution = resolutionOf(REFERENCE_SYNC_CONFIGURATION);
  assert.equal(resolution.status, "resolved");

  assert.equal(queueBindingOf(resolution.execution, "run-1"), undefined);
});

test("SQS のキュー名は、英数字・ハイフン・下線で、長さの上限までに限る", () => {
  const longestAllowed = "a".repeat(80);

  assert.ok(isSqsQueueName(attackQueueNameOf("0f8fad5b-d9cb-469f-a165-70867728950e")));
  assert.ok(isSqsQueueName(longestAllowed));
  assert.ok(isSqsQueueName("with_underscore-and-hyphen"));
  assert.equal(isSqsQueueName(`${longestAllowed}a`), false);
  assert.equal(isSqsQueueName(""), false);
  assert.equal(isSqsQueueName(attackQueueNameOf("run 1")), false);
  assert.equal(isSqsQueueName(attackQueueNameOf("run/1")), false);
  assert.equal(isSqsQueueName(attackQueueNameOf("実行")), false);
});
