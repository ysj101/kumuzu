import assert from "node:assert/strict";
import { test } from "node:test";
import { PRIVATE_DATABASE_API_BASE } from "../src/domain/privateDatabase/applyResult.ts";
import {
  WITHOUT_CONNECTIONS,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import {
  privateDatabaseReadBackSchema,
  type ServerReadBack,
} from "../src/domain/privateDatabase/readBack.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { INTERNET_SOURCE, type Ingress } from "../src/domain/privateDatabase/ingress.ts";
import type {
  InternetRouteReading,
  ObservedInstance,
  ObservedNetwork,
  ObservedSecurityGroup,
  ObservedSubnet,
  RouteTableReading,
} from "../src/runner/privateDatabase/privateNetwork.ts";
import { readBackConfiguration } from "../src/runner/privateDatabase/readBackConfiguration.ts";
import { readBackServers, routeTableVpcsOf } from "../src/runner/privateDatabase/serverReadBack.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  createMemoryPrivateNetwork,
  mainRouteTableIdOf,
  type MemoryPrivateNetwork,
} from "./memory_private_network.ts";
import {
  DATABASE_SERVER,
  instanceOf,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  subnetOf,
  vpcOf,
  WEB_SERVER,
} from "./private_database_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";

const VPC_ID = "vpc-a";
const OTHER_VPC_ID = "vpc-b";

const subnetIn = (
  resourceId: string,
  elementId: string,
  vpcResourceId = VPC_ID,
): ObservedSubnet => ({ resourceId, elementId, vpcResourceId, cidrBlock: "10.0.0.0/24" });

const groupIdOf = (elementId: string): string => `sg-${elementId}`;

const instance = (
  resourceId: string,
  elementId: string,
  subnetResourceId: string | null,
  state: ObservedInstance["state"] = "live",
  publicIp = false,
): ObservedInstance => ({
  resourceId,
  elementId,
  subnetResourceId,
  securityGroupResourceIds: [groupIdOf(elementId)],
  publicIp,
  state,
});

const groupOf = (elementId: string, ingress: Ingress[] = []): ObservedSecurityGroup => ({
  resourceId: groupIdOf(elementId),
  elementId,
  vpcResourceId: VPC_ID,
  ingress,
});

const activeRoute = (internetGatewayResourceId: string): InternetRouteReading => ({
  internetGatewayResourceId,
  state: "active",
});

const mainTable = (
  vpcResourceId: string,
  internetRoutes: InternetRouteReading[] = [],
): RouteTableReading => ({
  resourceId: `rtb-main-${vpcResourceId}`,
  vpcResourceId,
  main: true,
  associatedSubnetResourceIds: [],
  internetRoutes,
});

const associatedTable = (
  resourceId: string,
  associatedSubnetResourceIds: string[],
  internetRoutes: InternetRouteReading[],
  vpcResourceId = VPC_ID,
): RouteTableReading => ({
  resourceId,
  vpcResourceId,
  main: false,
  associatedSubnetResourceIds,
  internetRoutes,
});

const PUBLIC = subnetIn("subnet-pub", PUBLIC_SUBNET.id);
const PRIVATE = subnetIn("subnet-priv", PRIVATE_SUBNET.id);
const INTERNET_TABLE = associatedTable("rtb-internet", [PUBLIC.resourceId], [activeRoute("igw-a")]);
const ROUTE_TABLES = [mainTable(VPC_ID), INTERNET_TABLE];

const networkOf = (
  instances: ObservedInstance[],
  subnets: ObservedSubnet[] = [PUBLIC, PRIVATE],
  securityGroups: ObservedSecurityGroup[] = instances.map(({ elementId }) => groupOf(elementId)),
): ObservedNetwork => ({
  vpcs: [{ resourceId: VPC_ID, elementId: MAIN_VPC.id }],
  subnets,
  internetGateways: [],
  routeTables: [],
  securityGroups,
  instances,
});

const PLACED = networkOf([
  instance("i-web", WEB_SERVER.id, PUBLIC.resourceId),
  instance("i-db", DATABASE_SERVER.id, PRIVATE.resourceId),
]);

const reasonOf = (readBack: ServerReadBack | undefined): string => {
  assert.equal(readBack?.status, "unread", JSON.stringify(readBack));
  return readBack.status === "unread" ? readBack.reason : "";
};

test("経路表を関連付けたサブネットのサーバーは経路あり、関連付けの無いサブネットのサーバーはメイン経路表を根拠に経路なし", () => {
  assert.deepEqual(readBackServers(PRIVATE_DATABASE_CONFIGURATION, PLACED, ROUTE_TABLES), {
    [WEB_SERVER.id]: {
      status: "located",
      instanceResourceId: "i-web",
      publicIp: false,
      subnet: {
        elementId: PUBLIC_SUBNET.id,
        resourceId: PUBLIC.resourceId,
        vpcResourceId: VPC_ID,
      },
      routeTable: { resourceId: INTERNET_TABLE.resourceId, association: "subnet" },
      internetRoute: { state: "active", internetGatewayResourceId: "igw-a" },
      securityGroup: { resourceId: groupIdOf(WEB_SERVER.id), ingress: [] },
    },
    [DATABASE_SERVER.id]: {
      status: "located",
      instanceResourceId: "i-db",
      publicIp: false,
      subnet: {
        elementId: PRIVATE_SUBNET.id,
        resourceId: PRIVATE.resourceId,
        vpcResourceId: VPC_ID,
      },
      routeTable: { resourceId: mainTable(VPC_ID).resourceId, association: "main" },
      internetRoute: { state: "absent" },
      securityGroup: { resourceId: groupIdOf(DATABASE_SERVER.id), ingress: [] },
    },
  });
});

test("パブリック IP と、そのサーバーのグループの受信の許可を読み戻す", () => {
  const webIngress: Ingress[] = [{ source: INTERNET_SOURCE, port: 80 }];
  const observed = networkOf(
    [instance("i-web", WEB_SERVER.id, PUBLIC.resourceId, "live", true)],
    [PUBLIC, PRIVATE],
    [groupOf(WEB_SERVER.id, webIngress)],
  );

  const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, observed, ROUTE_TABLES)[
    WEB_SERVER.id
  ];

  assert.ok(readBack?.status === "located");
  assert.equal(readBack.publicIp, true);
  assert.deepEqual(readBack.securityGroup, {
    resourceId: groupIdOf(WEB_SERVER.id),
    ingress: webIngress,
  });
});

test("インスタンスが入っていないグループと、ほかのサーバーのグループは読まず、許可を推測で埋めない", () => {
  const cases: { name: string; observed: ObservedNetwork }[] = [
    {
      name: "インスタンスが自分のグループに入っていない",
      observed: networkOf(
        [{ ...instance("i-web", WEB_SERVER.id, PUBLIC.resourceId), securityGroupResourceIds: [] }],
        [PUBLIC, PRIVATE],
        [groupOf(WEB_SERVER.id, [{ source: INTERNET_SOURCE, port: 80 }])],
      ),
    },
    {
      name: "読めたのはほかのサーバーのグループだけ",
      observed: networkOf(
        [instance("i-web", WEB_SERVER.id, PUBLIC.resourceId)],
        [PUBLIC, PRIVATE],
        [groupOf(DATABASE_SERVER.id)],
      ),
    },
  ];
  cases.forEach(({ name, observed }) => {
    const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, observed, ROUTE_TABLES)[
      WEB_SERVER.id
    ];

    assert.ok(readBack?.status === "located", name);
    assert.equal(readBack.securityGroup, null, name);
  });
});

test("関連付けた経路表に 0.0.0.0/0 の経路が無ければ、メイン経路表ではなくその経路表を根拠に経路なし", () => {
  const withoutRoute = associatedTable("rtb-empty", [PUBLIC.resourceId], []);
  const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, PLACED, [
    mainTable(VPC_ID, [activeRoute("igw-main")]),
    withoutRoute,
  ])[WEB_SERVER.id];

  assert.ok(readBack?.status === "located");
  assert.deepEqual(readBack.routeTable, { resourceId: "rtb-empty", association: "subnet" });
  assert.deepEqual(readBack.internetRoute, { state: "absent" });
});

test("0.0.0.0/0 の経路があっても、状態が blackhole なら送り先を付けて blackhole と返す", () => {
  const blackhole: InternetRouteReading = {
    internetGatewayResourceId: "igw-gone",
    state: "blackhole",
  };
  const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, PLACED, [
    mainTable(VPC_ID, [blackhole]),
    INTERNET_TABLE,
  ])[DATABASE_SERVER.id];

  assert.ok(readBack?.status === "located");
  assert.deepEqual(readBack.routeTable, {
    resourceId: mainTable(VPC_ID).resourceId,
    association: "main",
  });
  assert.deepEqual(readBack.internetRoute, blackhole);
});

test("所属は図ではなく、読んだインスタンスのサブネットから引く", () => {
  const movedOnEmulator = networkOf([instance("i-db", DATABASE_SERVER.id, PUBLIC.resourceId)]);

  const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, movedOnEmulator, ROUTE_TABLES)[
    DATABASE_SERVER.id
  ];

  assert.ok(readBack?.status === "located");
  assert.deepEqual(readBack.subnet, {
    elementId: PUBLIC_SUBNET.id,
    resourceId: PUBLIC.resourceId,
    vpcResourceId: VPC_ID,
  });
  assert.deepEqual(readBack.internetRoute, { state: "active", internetGatewayResourceId: "igw-a" });
});

test("同じサブネットに置いたサーバーは、同じ経路表と同じ経路の有無になる", () => {
  const admin = instanceOf("admin001", PRIVATE_SUBNET.id);
  const configuration: PrivateDatabaseConfiguration = {
    ...WITHOUT_CONNECTIONS,
    elements: [...PRIVATE_DATABASE_CONFIGURATION.elements, admin],
  };
  const observed = networkOf([
    ...PLACED.instances,
    instance("i-admin", admin.id, PRIVATE.resourceId),
  ]);

  const result = readBackServers(configuration, observed, ROUTE_TABLES);

  const database = result[DATABASE_SERVER.id];
  const adminReadBack = result[admin.id];
  assert.ok(database?.status === "located" && adminReadBack?.status === "located");
  assert.deepEqual(
    [adminReadBack.subnet, adminReadBack.routeTable, adminReadBack.internetRoute],
    [database.subnet, database.routeTable, database.internetRoute],
  );
});

test("終了中のインスタンスは数えず、動いているインスタンスだけの所属を示す", () => {
  const replacing = networkOf([
    instance("i-old", DATABASE_SERVER.id, PUBLIC.resourceId, "shuttingDown"),
    instance("i-new", DATABASE_SERVER.id, PRIVATE.resourceId),
  ]);

  const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, replacing, ROUTE_TABLES)[
    DATABASE_SERVER.id
  ];

  assert.ok(readBack?.status === "located");
  assert.equal(readBack.instanceResourceId, "i-new");
  assert.deepEqual(readBack.internetRoute, { state: "absent" });
});

test("終了中のインスタンスしか無いサーバーは、所属を作らずに読めなかったと示す", () => {
  const onlyShuttingDown = networkOf([
    instance("i-old", WEB_SERVER.id, PUBLIC.resourceId, "shuttingDown"),
  ]);

  const result = readBackServers(PRIVATE_DATABASE_CONFIGURATION, onlyShuttingDown, ROUTE_TABLES);

  assert.match(reasonOf(result[WEB_SERVER.id]), /動いている EC2 インスタンスが見つかりません/);
});

test("別の VPC のサブネットにいるサーバーは、その VPC のメイン経路表で決まり、ほかの VPC の経路表を使わない", () => {
  const otherVpc = vpcOf("othervpc");
  const otherSubnet = subnetOf("other001", otherVpc.id, "10.0.0.0/24");
  const server = instanceOf("server01", otherSubnet.id);
  const configuration: PrivateDatabaseConfiguration = {
    ...WITHOUT_CONNECTIONS,
    elements: [otherVpc, otherSubnet, server],
  };
  const observedSubnet = subnetIn("subnet-other", otherSubnet.id, OTHER_VPC_ID);
  const observed = networkOf(
    [instance("i-other", server.id, observedSubnet.resourceId)],
    [PUBLIC, observedSubnet],
  );

  const readBack = readBackServers(configuration, observed, [
    mainTable(VPC_ID, [activeRoute("igw-a")]),
    INTERNET_TABLE,
    mainTable(OTHER_VPC_ID),
  ])[server.id];

  assert.ok(readBack?.status === "located");
  assert.deepEqual(readBack.routeTable, {
    resourceId: mainTable(OTHER_VPC_ID).resourceId,
    association: "main",
  });
  assert.deepEqual(readBack.internetRoute, { state: "absent" });
});

test("結果は構成の EC2 ごとで、VPC とサブネットや図に無いインスタンスは含めない", () => {
  const withStranger = networkOf([
    ...PLACED.instances,
    instance("i-stranger", "stranger", PUBLIC.resourceId),
  ]);

  const result = readBackServers(PRIVATE_DATABASE_CONFIGURATION, withStranger, ROUTE_TABLES);

  assert.deepEqual(Object.keys(result).toSorted(), [WEB_SERVER.id, DATABASE_SERVER.id].toSorted());
  assert.deepEqual(
    readBackServers(
      { elements: [MAIN_VPC, PUBLIC_SUBNET], ...WITHOUT_CONNECTIONS },
      PLACED,
      ROUTE_TABLES,
    ),
    {},
  );
});

test("何も読めなかったときは、どのサーバーも所属を作らずに読めなかったと示す", () => {
  const result = readBackServers(PRIVATE_DATABASE_CONFIGURATION, networkOf([], []), []);

  [WEB_SERVER.id, DATABASE_SERVER.id].forEach((elementId) => {
    assert.match(reasonOf(result[elementId]), /動いている EC2 インスタンスが見つかりません/);
  });
});

test("読んだ中身が食い違うときは、推測で埋めずに、どこが読めなかったかを示す", () => {
  const cases: {
    name: string;
    observed: ObservedNetwork;
    tables: RouteTableReading[];
    reason: RegExp;
  }[] = [
    {
      name: "同じサーバーのインスタンスが二つ動いている",
      observed: networkOf([
        instance("i-one", WEB_SERVER.id, PUBLIC.resourceId),
        instance("i-two", WEB_SERVER.id, PRIVATE.resourceId),
      ]),
      tables: ROUTE_TABLES,
      reason: /複数動いています: i-one, i-two/,
    },
    {
      name: "インスタンスの所属サブネットが空",
      observed: networkOf([instance("i-web", WEB_SERVER.id, null)]),
      tables: ROUTE_TABLES,
      reason: /i-web の所属サブネットが空です/,
    },
    {
      name: "所属サブネットにタグが無い",
      observed: networkOf([instance("i-web", WEB_SERVER.id, "subnet-untagged")]),
      tables: ROUTE_TABLES,
      reason: /subnet-untagged に要素 ID のタグがありません/,
    },
    {
      name: "サブネットに経路表が二つ関連付いている",
      observed: PLACED,
      tables: [
        ...ROUTE_TABLES,
        associatedTable("rtb-second", [PUBLIC.resourceId], [activeRoute("igw-a")]),
      ],
      reason: /subnet-pub に経路表が複数関連付いています: rtb-internet, rtb-second/,
    },
    {
      name: "関連付けもメイン経路表も無い",
      observed: PLACED,
      tables: [mainTable(OTHER_VPC_ID)],
      reason: /subnet-pub が使う経路表が見つかりません/,
    },
    {
      name: "経路表を一つも読めていない",
      observed: PLACED,
      tables: [],
      reason: /subnet-pub が使う経路表が見つかりません/,
    },
  ];
  cases.forEach(({ name, observed, tables, reason }) => {
    const readBack = readBackServers(PRIVATE_DATABASE_CONFIGURATION, observed, tables)[
      WEB_SERVER.id
    ];
    assert.match(reasonOf(readBack), reason, name);
  });
});

test("経路表は、サブネットのある VPC をどれも一度ずつ読む", () => {
  const observed = networkOf(
    [],
    [PUBLIC, PRIVATE, subnetIn("subnet-other", "other001", OTHER_VPC_ID)],
  );

  assert.deepEqual(routeTableVpcsOf(observed), [VPC_ID, OTHER_VPC_ID]);
  assert.deepEqual(routeTableVpcsOf(networkOf([], [])), []);
});

test("反映してから読み戻し、経路を関連付けたサブネットのサーバーだけが経路あり", async () => {
  const network = createMemoryPrivateNetwork();

  const { applied, servers } = await readBackConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  const [vpc] = network.state().vpcs;
  assert.ok(vpc !== undefined);
  assert.ok(Object.values(applied.elements).every(({ status }) => status === "available"));
  const web = servers[WEB_SERVER.id];
  const database = servers[DATABASE_SERVER.id];
  assert.ok(web?.status === "located" && database?.status === "located");
  assert.equal(web.subnet.elementId, PUBLIC_SUBNET.id);
  assert.equal(web.internetRoute.state, "active");
  assert.equal(database.subnet.elementId, PRIVATE_SUBNET.id);
  assert.deepEqual(database.routeTable, {
    resourceId: mainRouteTableIdOf(vpc.resourceId),
    association: "main",
  });
  assert.deepEqual(database.internetRoute, { state: "absent" });
});

test("サーバーを経路のあるサブネットへ移して読み戻すと、入れ替えた新しいインスタンスで経路ありになる", async () => {
  const network = createMemoryPrivateNetwork();
  const before = await readBackConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);
  const moved: PrivateDatabaseConfiguration = {
    ...WITHOUT_CONNECTIONS,
    elements: PRIVATE_DATABASE_CONFIGURATION.elements.map((element) =>
      element.id === DATABASE_SERVER.id
        ? { ...DATABASE_SERVER, subnetId: PUBLIC_SUBNET.id }
        : element,
    ),
  };

  const after = await readBackConfiguration(network, moved);

  const previous = before.servers[DATABASE_SERVER.id];
  const current = after.servers[DATABASE_SERVER.id];
  assert.ok(previous?.status === "located" && current?.status === "located");
  assert.notEqual(current.instanceResourceId, previous.instanceResourceId);
  assert.equal(current.subnet.elementId, PUBLIC_SUBNET.id);
  assert.equal(current.internetRoute.state, "active");
});

test("反映が止まったら読み戻さず、どのサーバーにもその理由を示す", async () => {
  const network = createMemoryPrivateNetwork({ atCall: 0, when: "before" });
  const reads = { count: 0 };
  const counted: MemoryPrivateNetwork = {
    ...network,
    readRouteTables: async (vpcResourceIds) => {
      reads.count += 1;
      return network.readRouteTables(vpcResourceIds);
    },
  };

  const { applied, servers } = await readBackConfiguration(counted, PRIVATE_DATABASE_CONFIGURATION);

  assert.ok(applied.steps.some(({ outcome }) => outcome === "failed"));
  assert.equal(reads.count, 0);
  [WEB_SERVER.id, DATABASE_SERVER.id].forEach((elementId) => {
    assert.match(reasonOf(servers[elementId]), /反映が終わらなかったため/);
  });
});

test("経路表を読めなければ、反映の結果はそのまま返し、どのサーバーにも読めなかった理由を示す", async () => {
  const network: MemoryPrivateNetwork = {
    ...createMemoryPrivateNetwork(),
    readRouteTables: async () => {
      throw new Error("接続できません");
    },
  };

  const { applied, servers } = await readBackConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  assert.ok(Object.values(applied.elements).every(({ status }) => status === "available"));
  [WEB_SERVER.id, DATABASE_SERVER.id].forEach((elementId) => {
    assert.match(reasonOf(servers[elementId]), /読み戻せませんでした: .*接続できません/);
  });
});

const postReadBack = (network: MemoryPrivateNetwork, body: unknown) =>
  createRunnerApp({
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(),
    worldBoss: worldBossDependencies(),
    privateNetwork: network,
  }).request(`${PRIVATE_DATABASE_API_BASE}/read-back`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("POST /api/private-database/read-back は反映して読み戻した結果を返し、所属先の無い構成は 400 で断る", async () => {
  const network = createMemoryPrivateNetwork();

  const response = await postReadBack(network, PRIVATE_DATABASE_CONFIGURATION);
  const refused = await postReadBack(network, { elements: [WEB_SERVER], ...WITHOUT_CONNECTIONS });

  assert.equal(response.status, 200);
  const { servers } = privateDatabaseReadBackSchema.parse(await response.json());
  assert.equal(servers[WEB_SERVER.id]?.status, "located");
  assert.equal(refused.status, 400);
});
