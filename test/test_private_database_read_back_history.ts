import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrivateDatabaseApplyResult } from "../src/domain/privateDatabase/applyResult.ts";
import {
  WITHOUT_CONNECTIONS,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import type { ReachabilityVerdict } from "../src/domain/privateDatabase/reachability.ts";
import type {
  PrivateDatabaseReadBack,
  ServerReadBack,
} from "../src/domain/privateDatabase/readBack.ts";
import {
  applyFailureOf,
  configurationVersionOf,
  labelIn,
  serverFactsOf,
  withReachability,
  withReadBack,
  type ReadBackRecord,
} from "../src/web/privateDatabase/readBackHistory.ts";
import {
  DATABASE_SERVER,
  FROM_INTERNET,
  PRIVATE_DATABASE_CONFIGURATION,
  PUBLIC_SUBNET,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

const WEB_PORT = 443;

const APPLIED: PrivateDatabaseApplyResult = {
  elements: Object.fromEntries(
    PRIVATE_DATABASE_CONFIGURATION.elements.map(({ id }) => [
      id,
      { status: "available", resourceId: `r-${id}`, replacedResourceIds: [] },
    ]),
  ),
  steps: [],
};

const located = (subnetElementId: string, present: boolean): ServerReadBack => ({
  status: "located",
  instanceResourceId: "i-1",
  publicIp: false,
  subnet: { elementId: subnetElementId, resourceId: "subnet-1", vpcResourceId: "vpc-1" },
  routeTable: { resourceId: "rtb-1", association: present ? "subnet" : "main" },
  internetRoute: present
    ? { state: "active", internetGatewayResourceId: "igw-1" }
    : { state: "absent" },
  securityGroup: null,
});

const readBackOf = (servers: Record<string, ServerReadBack>): PrivateDatabaseReadBack => ({
  applied: APPLIED,
  servers,
});

const withElements = (
  configuration: PrivateDatabaseConfiguration,
  change: (
    element: PrivateDatabaseConfiguration["elements"][number],
  ) => PrivateDatabaseConfiguration["elements"][number],
): PrivateDatabaseConfiguration => ({
  elements: configuration.elements.map(change),
  ...WITHOUT_CONNECTIONS,
});

const DATABASE_IN_PUBLIC = withElements(PRIVATE_DATABASE_CONFIGURATION, (element) =>
  element.id === DATABASE_SERVER.id ? { ...DATABASE_SERVER, subnetId: PUBLIC_SUBNET.id } : element,
);

const historyOf = (...configurations: PrivateDatabaseConfiguration[]): ReadBackRecord[] =>
  configurations.reduce<ReadBackRecord[]>(
    (records, configuration) => withReadBack(records, configuration, readBackOf({})),
    [],
  );

test("最初に調べた構成は構成 1 で、反映が見る項目が変わるたびに次の版になる", () => {
  const records = historyOf(PRIVATE_DATABASE_CONFIGURATION, DATABASE_IN_PUBLIC);

  assert.deepEqual(
    records.map(({ order, version }) => [order, version]),
    [
      [1, 1],
      [2, 2],
    ],
  );
  assert.equal(configurationVersionOf([], PRIVATE_DATABASE_CONFIGURATION), 1);
});

test("前と同じ構成に戻して調べると、前の版を付ける", () => {
  const records = historyOf(
    PRIVATE_DATABASE_CONFIGURATION,
    DATABASE_IN_PUBLIC,
    PRIVATE_DATABASE_CONFIGURATION,
  );

  assert.deepEqual(
    records.map(({ version }) => version),
    [1, 2, 1],
  );
  assert.equal(configurationVersionOf(records, DATABASE_IN_PUBLIC), 2);
});

test("名前や座標を変えただけでは版を変えず、インターネットへの切り替えを変えると版を変える", () => {
  const records = historyOf(PRIVATE_DATABASE_CONFIGURATION);
  const renamedAndMoved = withElements(PRIVATE_DATABASE_CONFIGURATION, (element) =>
    element.kind === "ec2Instance"
      ? { ...element, label: "名前を変えた", position: { x: 10, y: 20 } }
      : element,
  );
  const disconnected = withElements(PRIVATE_DATABASE_CONFIGURATION, (element) =>
    element.kind === "subnet" ? { ...element, routesToInternet: false } : element,
  );

  assert.equal(configurationVersionOf(records, renamedAndMoved), 1);
  assert.equal(configurationVersionOf(records, disconnected), 2);
});

test("あとから調べても、前の結果は調べたときの構成と結果のまま残る", () => {
  const first = withReadBack(
    [],
    PRIVATE_DATABASE_CONFIGURATION,
    readBackOf({
      [DATABASE_SERVER.id]: located("private01", false),
    }),
  );

  const both = withReadBack(
    first,
    DATABASE_IN_PUBLIC,
    readBackOf({
      [DATABASE_SERVER.id]: located(PUBLIC_SUBNET.id, true),
    }),
  );

  assert.deepEqual(both[0], first[0]);
  assert.equal(both[0]?.configuration, PRIVATE_DATABASE_CONFIGURATION);
  assert.equal(both[1]?.configuration, DATABASE_IN_PUBLIC);
});

test("届くかを確かめた結果は、調べた結果と同じ並びに、同じ版と回数の付け方で積む", () => {
  const verdict: ReachabilityVerdict = {
    query: { from: FROM_INTERNET, to: WEB_SERVER.id, port: WEB_PORT },
    reachability: { status: "unreachable", stages: [] },
  };

  const records = withReachability(
    withReadBack([], PRIVATE_DATABASE_CONFIGURATION, readBackOf({})),
    DATABASE_IN_PUBLIC,
    { readBack: readBackOf({}), verdicts: [verdict] },
  );

  assert.deepEqual(
    records.map(({ order, version, verdicts }) => [order, version, verdicts]),
    [
      [1, 1, []],
      [2, 2, [verdict]],
    ],
  );
});

test("サーバーごとの事実は、調べたときの構成の並びと名前で並び、結果に無いサーバーは読めなかったと示す", () => {
  const renamed = withElements(PRIVATE_DATABASE_CONFIGURATION, (element) =>
    element.id === WEB_SERVER.id ? { ...WEB_SERVER, label: "Web サーバー" } : element,
  );
  const [record] = withReadBack(
    [],
    renamed,
    readBackOf({
      [DATABASE_SERVER.id]: located("private01", false),
    }),
  );
  assert.ok(record !== undefined);

  const facts = serverFactsOf(record);

  assert.deepEqual(
    facts.map(({ elementId, label, readBack }) => [elementId, label, readBack.status]),
    [
      [WEB_SERVER.id, "Web サーバー", "unread"],
      [DATABASE_SERVER.id, DATABASE_SERVER.label, "located"],
    ],
  );
});

test("結果に無いサーバーの要素 ID が継承した名前（constructor）と同じでも、読めなかったと示す", () => {
  const server = { ...WEB_SERVER, id: "constructor" };
  const [record] = withReadBack([], { elements: [server], ...WITHOUT_CONNECTIONS }, readBackOf({}));
  assert.ok(record !== undefined);

  assert.deepEqual(
    serverFactsOf(record).map(({ readBack }) => readBack.status),
    ["unread"],
  );
});

test("サブネットの名前は構成から引き、構成に無い要素 ID はそのまま示す", () => {
  const renamed = withElements(PRIVATE_DATABASE_CONFIGURATION, (element) =>
    element.id === PUBLIC_SUBNET.id ? { ...PUBLIC_SUBNET, label: "公開" } : element,
  );

  assert.equal(labelIn(renamed, PUBLIC_SUBNET.id), "公開");
  assert.equal(labelIn(renamed, "unknown01"), "unknown01");
});

test("読み戻す前の反映が止まった理由を示し、反映が終わっていれば何も示さない", () => {
  const stopped: PrivateDatabaseApplyResult = {
    elements: {
      ...APPLIED.elements,
      [WEB_SERVER.id]: { status: "failed", reason: "起動できない" },
    },
    steps: [
      { description: "VPC を作る", outcome: "done" },
      { description: "起動する", outcome: "failed", reason: "起動できない" },
    ],
  };
  const unread: PrivateDatabaseApplyResult = {
    elements: { [WEB_SERVER.id]: { status: "failed", reason: "今の状態を読めませんでした" } },
    steps: [],
  };
  const recordOf = (applied: PrivateDatabaseApplyResult): ReadBackRecord => ({
    order: 1,
    version: 1,
    configuration: PRIVATE_DATABASE_CONFIGURATION,
    result: { applied, servers: {} },
    verdicts: [],
  });

  assert.equal(applyFailureOf(recordOf(stopped)), "起動できない");
  assert.equal(applyFailureOf(recordOf(unread)), "今の状態を読めませんでした");
  assert.equal(applyFailureOf(recordOf(APPLIED)), null);
});
