import assert from "node:assert/strict";
import { test } from "node:test";
import {
  worldBossConfigurationSchema,
  type WorldBossConfiguration,
} from "../src/domain/worldBoss/configuration.ts";
import type { NewConnection } from "../src/domain/worldBoss/configurationEditing.ts";
import {
  configurationProblemSchema,
  resolveConfiguration,
  type ConfigurationProblem,
} from "../src/domain/worldBoss/configurationResolution.ts";
import { snapshotConfiguration } from "../src/domain/worldBoss/configurationSnapshot.ts";
import {
  DISPLAY_METHOD_LABEL,
  DISPLAY_METHOD_SUMMARY,
  UNDECLARED_REREAD_NOTE,
} from "../src/domain/worldBoss/displayResolution.ts";
import { referenceConfigurationSchema } from "../src/domain/worldBoss/experimentExpectation.ts";
import {
  REFERENCE_ASYNC_CONFIGURATION,
  REFERENCE_CONFIGURATION_LABEL,
  REFERENCE_CONFIGURATIONS,
  REFERENCE_NOTIFIED_CONFIGURATION,
  REFERENCE_SYNC_CONFIGURATION,
} from "../src/domain/worldBoss/referenceConfigurations.ts";
import {
  AOI,
  ASYNC_NOTIFIED_CONFIGURATION,
  connected,
  NOTIFIER,
  RECEPTION,
  REN,
  withNotification,
  withoutConnectionBetween,
  withResource,
  WORKER,
} from "./world_boss_configuration_fixtures.ts";

const TABLE = "bosstable";
const OTHER_TABLE = "table002";
const QUEUE = "attackqueue";

const resolutionOf = (configuration: WorldBossConfiguration) =>
  resolveConfiguration(snapshotConfiguration(configuration));

const problemsOf = (configuration: WorldBossConfiguration): ConfigurationProblem[] => {
  const resolution = resolutionOf(configuration);
  assert.equal(resolution.status, "unresolved");
  resolution.problems.forEach((problem) => configurationProblemSchema.parse(problem));
  return resolution.problems;
};

const endpointsOf = (configuration: WorldBossConfiguration): [string, string][] =>
  problemsOf(configuration).map((problem) => [problem.kind, problem.nodeId]);

const displayOf = (configuration: WorldBossConfiguration) => {
  const resolution = resolutionOf(configuration);
  assert.equal(resolution.status, "resolved", JSON.stringify(resolution));
  return resolution.execution.display;
};

const readLine = (terminalNodeId: string, tableNodeId = TABLE): NewConnection => ({
  sourceNodeId: terminalNodeId,
  targetNodeId: tableNodeId,
  operation: "readConfirmedState",
});

const SYNC_REREAD = connected(
  connected(REFERENCE_SYNC_CONFIGURATION, "line0001", readLine(AOI)),
  "line0002",
  readLine(REN),
);

test("表示の線を描いていない構成は、既定の読直しとして、今までどおり解決される", () => {
  const undeclared = { method: "reread", declared: false };

  assert.deepEqual(displayOf(REFERENCE_SYNC_CONFIGURATION), undeclared);
  assert.deepEqual(displayOf(REFERENCE_ASYNC_CONFIGURATION), undeclared);
  assert.deepEqual(
    displayOf(withResource(REFERENCE_SYNC_CONFIGURATION, "queue001", "sqsQueue")),
    undeclared,
  );
  assert.match(UNDECLARED_REREAD_NOTE, /表示の線.*既定の読直し/);
});

test("二人の端末から確定状態を持つテーブルへ読直しの線を引くと、描いた読直しとして解決される", () => {
  assert.deepEqual(displayOf(SYNC_REREAD), { method: "reread", declared: true });
});

test("参照の通知構成は、受付が通知配送へ渡し、通知配送が二人の端末へ届ける通知として解決される", () => {
  assert.deepEqual(resolutionOf(REFERENCE_NOTIFIED_CONFIGURATION), {
    status: "resolved",
    execution: {
      mode: "sync",
      receptionNodeId: RECEPTION,
      tableNodeId: TABLE,
      display: {
        method: "notification",
        notifierNodeId: NOTIFIER,
        publisherNodeId: RECEPTION,
        subscribers: ["aoi", "ren"],
      },
    },
  });
});

test("非同期の構成では、HP を確定する集計ワーカーが通知配送へ渡す", () => {
  const resolution = resolutionOf(ASYNC_NOTIFIED_CONFIGURATION);

  assert.equal(resolution.status, "resolved");
  assert.equal(resolution.status === "resolved" && resolution.execution.mode, "async");
  assert.deepEqual(displayOf(ASYNC_NOTIFIED_CONFIGURATION), {
    method: "notification",
    notifierNodeId: NOTIFIER,
    publisherNodeId: WORKER,
    subscribers: ["aoi", "ren"],
  });
});

test("参照の通知構成から通知の線を 1 本ずつ外すと、その線が出るはずの端点が示される", () => {
  const cases: [string, string, string, RegExp][] = [
    [
      RECEPTION,
      NOTIFIER,
      RECEPTION,
      /「Lambda（受付）」から「AppSync Events」への「確定状態の更新を渡す」がありません。この構成で HP を確定するのは「Lambda（受付）」/,
    ],
    [
      NOTIFIER,
      AOI,
      NOTIFIER,
      /「AppSync Events」から「アオイの端末」への「確定状態を通知」がありません/,
    ],
    [
      NOTIFIER,
      REN,
      NOTIFIER,
      /「AppSync Events」から「レンの端末」への「確定状態を通知」がありません/,
    ],
  ];

  for (const [sourceNodeId, targetNodeId, endpointNodeId, message] of cases) {
    const problems = problemsOf(
      withoutConnectionBetween(REFERENCE_NOTIFIED_CONFIGURATION, sourceNodeId, targetNodeId),
    );

    assert.equal(problems.length, 1, `${sourceNodeId}>${targetNodeId}`);
    assert.equal(problems[0]?.kind, "missingConnection");
    assert.equal(problems[0]?.nodeId, endpointNodeId);
    assert.match(problems[0]?.message ?? "", message);
  }
});

test("通知配送から端末への線が 1 本だけの構成は、渡す線と、もう一人への線の両方が示される", () => {
  const onlyAoi = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", {
    sourceNodeId: NOTIFIER,
    targetNodeId: AOI,
    operation: "notifyConfirmedState",
  });

  assert.deepEqual(endpointsOf(onlyAoi), [
    ["missingConnection", RECEPTION],
    ["missingConnection", NOTIFIER],
  ]);
});

test("確定を知らない部品から通知配送へ渡す線は、その部品を示して解決しない", () => {
  const workerInSync = withNotification(REFERENCE_SYNC_CONFIGURATION, WORKER);
  const receptionInAsync = withNotification(REFERENCE_ASYNC_CONFIGURATION, RECEPTION);

  assert.deepEqual(endpointsOf(workerInSync), [
    ["missingConnection", RECEPTION],
    ["misplacedConnection", WORKER],
  ]);
  assert.deepEqual(endpointsOf(receptionInAsync), [
    ["missingConnection", WORKER],
    ["misplacedConnection", RECEPTION],
  ]);
  assert.match(
    problemsOf(receptionInAsync)[1]?.message ?? "",
    /この構成で HP を確定するのは「Lambda（集計）」で、「Lambda（受付）」は確定を知りません/,
  );
});

test("確定する部品と確定しない部品の両方から渡す線があると、確定しない部品だけが示される", () => {
  const both = connected(REFERENCE_NOTIFIED_CONFIGURATION, "line0001", {
    sourceNodeId: WORKER,
    targetNodeId: NOTIFIER,
    operation: "handOverConfirmedState",
  });

  assert.deepEqual(endpointsOf(both), [["misplacedConnection", WORKER]]);
});

test("読直しの線が片方の端末にしか無い構成は、線の無い端末が示される", () => {
  const onlyAoi = connected(REFERENCE_SYNC_CONFIGURATION, "line0001", readLine(AOI));

  const problems = problemsOf(onlyAoi);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["missingConnection", REN]],
  );
  assert.match(
    problems[0]?.message ?? "",
    /「レンの端末」から「DynamoDB テーブル」への「確定状態を読み直す」がありません/,
  );
});

test("確定状態を持たないテーブルや、複数のテーブルを読み直す端末は、その端末が示される", () => {
  const twoTables = withResource(SYNC_REREAD, OTHER_TABLE, "dynamoDbTable");
  const wrongTable = connected(
    withoutConnectionBetween(twoTables, REN, TABLE),
    "line0003",
    readLine(REN, OTHER_TABLE),
  );
  const bothTables = connected(twoTables, "line0003", readLine(REN, OTHER_TABLE));

  assert.deepEqual(endpointsOf(wrongTable), [["misplacedConnection", REN]]);
  assert.match(
    problemsOf(wrongTable)[0]?.message ?? "",
    /HP を確定するテーブル「boss-state」ではありません/,
  );
  assert.deepEqual(endpointsOf(bothTables), [["ambiguousConnection", REN]]);
});

test("同じ端末に読直しと通知の両方の線があると、どちらで表示を作るか決まらないと示される", () => {
  const doubled = connected(REFERENCE_NOTIFIED_CONFIGURATION, "line0001", readLine(AOI));

  const problems = problemsOf(doubled);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["ambiguousConnection", AOI]],
  );
  assert.match(problems[0]?.message ?? "", /両方の線があります。どちらで表示を作るかが決まらない/);
});

test("端末ごとに方式が違う構成は、理由を示して解決しない", () => {
  const renNotifiedAoiRereads = connected(
    withoutConnectionBetween(REFERENCE_NOTIFIED_CONFIGURATION, NOTIFIER, AOI),
    "line0001",
    readLine(AOI),
  );

  const problems = problemsOf(renNotifiedAoiRereads);

  assert.deepEqual(
    problems.map((problem) => [problem.kind, problem.nodeId]),
    [["ambiguousConnection", NOTIFIER]],
  );
  assert.match(problems[0]?.message ?? "", /二人の端末は同じ方式にします/);
});

test("攻撃の経路が解決できない構成でも、表示の線の問題は同じ一覧に並ぶ", () => {
  const withoutUpdate = withoutConnectionBetween(
    withoutConnectionBetween(REFERENCE_NOTIFIED_CONFIGURATION, RECEPTION, TABLE),
    RECEPTION,
    NOTIFIER,
  );
  const completeNotification = withoutConnectionBetween(
    ASYNC_NOTIFIED_CONFIGURATION,
    QUEUE,
    WORKER,
  );

  assert.deepEqual(endpointsOf(withoutUpdate), [
    ["missingConnection", RECEPTION],
    ["missingConnection", NOTIFIER],
  ]);
  assert.match(
    problemsOf(withoutUpdate)[1]?.message ?? "",
    /HP を確定する部品（受付または集計ワーカー）/,
  );
  assert.deepEqual(endpointsOf(completeNotification), [["missingConnection", QUEUE]]);
});

test("参照構成はどれも解決でき、表示の方式には画面で示す名前と説明がある", () => {
  referenceConfigurationSchema.options.forEach((name) => {
    const configuration = REFERENCE_CONFIGURATIONS[name];
    assert.equal(worldBossConfigurationSchema.safeParse(configuration).success, true, name);
    assert.equal(resolutionOf(configuration).status, "resolved", name);
    assert.notEqual(REFERENCE_CONFIGURATION_LABEL[name], "");
  });
  assert.deepEqual(DISPLAY_METHOD_LABEL, { reread: "読直し", notification: "通知" });
  assert.match(DISPLAY_METHOD_SUMMARY.reread, /読直し.*表示を更新/);
  assert.match(DISPLAY_METHOD_SUMMARY.notification, /通知.*届いた最新バージョン/);
});
