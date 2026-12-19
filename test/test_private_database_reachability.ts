import assert from "node:assert/strict";
import { test } from "node:test";
import { PRIVATE_DATABASE_API_BASE } from "../src/domain/privateDatabase/applyResult.ts";
import { INTERNET_SOURCE, type Ingress } from "../src/domain/privateDatabase/ingress.ts";
import {
  privateDatabaseReachabilitySchema,
  type Reachability,
  type ReachabilityQuery,
  type ReachabilityStage,
} from "../src/domain/privateDatabase/reachability.ts";
import type { LocatedServer, ServerReadBack } from "../src/domain/privateDatabase/readBack.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { reachabilityOf } from "../src/runner/privateDatabase/reachability.ts";
import { reachabilityOfConfiguration } from "../src/runner/privateDatabase/reachabilityOfConfiguration.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import { createMemoryPrivateNetwork } from "./memory_private_network.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  fromInstance,
  FROM_INTERNET,
  INTERNET,
  MAIN_VPC,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  WEB_SERVER,
} from "./private_database_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";

const WEB_PORT = 80;
const DATABASE_PORT = 5432;
const CLOSED_PORT = 9999;
const VPC_ID = "vpc-a";
const OTHER_VPC_ID = "vpc-b";
const WEB_GROUP_ID = "sg-web";
const DATABASE_GROUP_ID = "sg-db";

type LocatedOptions = {
  publicIp?: boolean;
  routed?: boolean;
  ingress?: Ingress[];
  vpcResourceId?: string;
  securityGroupResourceId?: string;
};

const located = (
  instanceResourceId: string,
  subnetElementId: string,
  {
    publicIp = false,
    routed = false,
    ingress = [],
    vpcResourceId = VPC_ID,
    securityGroupResourceId = WEB_GROUP_ID,
  }: LocatedOptions = {},
): LocatedServer => ({
  status: "located",
  instanceResourceId,
  publicIp,
  subnet: { elementId: subnetElementId, resourceId: `subnet-${subnetElementId}`, vpcResourceId },
  routeTable: { resourceId: "rtb-1", association: routed ? "subnet" : "main" },
  internetRoute: routed
    ? { state: "active", internetGatewayResourceId: "igw-1" }
    : { state: "absent" },
  securityGroup: { resourceId: securityGroupResourceId, ingress },
});

const fromWebGroup = (port: number): Ingress => ({
  source: { kind: "securityGroup", resourceId: WEB_GROUP_ID },
  port,
});

// インターネットから Web へ届き、Web からデータベースへ届く読み戻し
const CONNECTED: Record<string, ServerReadBack> = {
  [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
    publicIp: true,
    routed: true,
    ingress: [{ source: INTERNET_SOURCE, port: WEB_PORT }],
    securityGroupResourceId: WEB_GROUP_ID,
  }),
  [DATABASE_SERVER.id]: located("i-db", PRIVATE_SUBNET.id, {
    ingress: [fromWebGroup(DATABASE_PORT)],
    securityGroupResourceId: DATABASE_GROUP_ID,
  }),
};

const fromInternetTo = (to: string, port: number): ReachabilityQuery => ({
  from: FROM_INTERNET,
  to,
  port,
});

const unmetChecks = (reachability: Reachability): ReachabilityStage["check"][] =>
  reachability.status === "unread"
    ? []
    : reachability.stages.filter(({ met }) => !met).map(({ check }) => check);

const reasonOf = (reachability: Reachability): string => {
  assert.equal(reachability.status, "unread", JSON.stringify(reachability));
  return reachability.status === "unread" ? reachability.reason : "";
};

test("インターネットからは、経路・パブリック IP・0.0.0.0/0 からの許可がそろえば届く", () => {
  const reachability = reachabilityOf(fromInternetTo(WEB_SERVER.id, WEB_PORT), CONNECTED);

  assert.equal(reachability.status, "reachable");
  assert.deepEqual(
    reachability.status === "reachable" ? reachability.stages.map(({ check }) => check) : [],
    ["internetRoute", "publicIp", "ingress"],
  );
});

test("インターネットからは、段が一つでも欠ければ届かず、欠けた段を根拠に示す", () => {
  const cases: { name: string; servers: Record<string, ServerReadBack>; unmet: string[] }[] = [
    {
      name: "経路が無い",
      servers: {
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
          publicIp: true,
          ingress: [{ source: INTERNET_SOURCE, port: WEB_PORT }],
        }),
      },
      unmet: ["internetRoute"],
    },
    {
      name: "パブリック IP が無い",
      servers: {
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
          routed: true,
          ingress: [{ source: INTERNET_SOURCE, port: WEB_PORT }],
        }),
      },
      unmet: ["publicIp"],
    },
    {
      name: "そのポートの許可が無い",
      servers: {
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
          publicIp: true,
          routed: true,
          ingress: [{ source: INTERNET_SOURCE, port: DATABASE_PORT }],
        }),
      },
      unmet: ["ingress"],
    },
    {
      name: "許可の送り元がグループだけ",
      servers: {
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
          publicIp: true,
          routed: true,
          ingress: [fromWebGroup(WEB_PORT)],
        }),
      },
      unmet: ["ingress"],
    },
    {
      name: "どの段も欠けている",
      servers: { [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id) },
      unmet: ["internetRoute", "publicIp", "ingress"],
    },
  ];
  cases.forEach(({ name, servers, unmet }) => {
    const reachability = reachabilityOf(fromInternetTo(WEB_SERVER.id, WEB_PORT), servers);

    assert.equal(reachability.status, "unreachable", name);
    assert.deepEqual(unmetChecks(reachability), unmet, name);
  });
});

test("経路が blackhole なら、送り先のゲートウェイを根拠に届かないとする", () => {
  const blackhole: LocatedServer = {
    ...located("i-web", PUBLIC_SUBNET.id, {
      publicIp: true,
      routed: true,
      ingress: [{ source: INTERNET_SOURCE, port: WEB_PORT }],
    }),
    internetRoute: { state: "blackhole", internetGatewayResourceId: "igw-gone" },
  };

  const reachability = reachabilityOf(fromInternetTo(WEB_SERVER.id, WEB_PORT), {
    [WEB_SERVER.id]: blackhole,
  });

  assert.deepEqual(unmetChecks(reachability), ["internetRoute"]);
  const stages = reachability.status === "unreachable" ? reachability.stages : [];
  assert.match(stages[0]?.detail ?? "", /igw-gone は blackhole/);
});

test("サーバーからは、同じ VPC で送り元のグループからの許可があれば、経路やパブリック IP が無くても届く", () => {
  const reachability = reachabilityOf(
    { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
    CONNECTED,
  );

  assert.equal(reachability.status, "reachable");
  assert.deepEqual(
    reachability.status === "reachable" ? reachability.stages.map(({ check }) => check) : [],
    ["sameVpc", "ingress"],
  );
});

test("サーバーからは、0.0.0.0/0 からの許可でも届く。送り元のアドレスを含む範囲だから", () => {
  const servers: Record<string, ServerReadBack> = {
    ...CONNECTED,
    [DATABASE_SERVER.id]: located("i-db", PRIVATE_SUBNET.id, {
      ingress: [{ source: INTERNET_SOURCE, port: DATABASE_PORT }],
      securityGroupResourceId: DATABASE_GROUP_ID,
    }),
  };

  const reachability = reachabilityOf(
    { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
    servers,
  );

  assert.equal(reachability.status, "reachable");
});

test("サーバーからは、別の VPC か、送り元を許可しない送り先には届かない", () => {
  const cases: { name: string; servers: Record<string, ServerReadBack>; unmet: string[] }[] = [
    {
      name: "別の VPC にいる",
      servers: {
        ...CONNECTED,
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, {
          publicIp: true,
          routed: true,
          vpcResourceId: OTHER_VPC_ID,
        }),
      },
      unmet: ["sameVpc"],
    },
    {
      name: "送り先の許可がほかのポート",
      servers: {
        ...CONNECTED,
        [DATABASE_SERVER.id]: located("i-db", PRIVATE_SUBNET.id, {
          ingress: [fromWebGroup(CLOSED_PORT)],
          securityGroupResourceId: DATABASE_GROUP_ID,
        }),
      },
      unmet: ["ingress"],
    },
    {
      name: "送り先に許可が一つも無い",
      servers: {
        ...CONNECTED,
        [DATABASE_SERVER.id]: located("i-db", PRIVATE_SUBNET.id, {
          securityGroupResourceId: DATABASE_GROUP_ID,
        }),
      },
      unmet: ["ingress"],
    },
    {
      name: "別の VPC で、許可も無い",
      servers: {
        [WEB_SERVER.id]: located("i-web", PUBLIC_SUBNET.id, { vpcResourceId: OTHER_VPC_ID }),
        [DATABASE_SERVER.id]: located("i-db", PRIVATE_SUBNET.id, {
          securityGroupResourceId: DATABASE_GROUP_ID,
        }),
      },
      unmet: ["sameVpc", "ingress"],
    },
  ];
  cases.forEach(({ name, servers, unmet }) => {
    const reachability = reachabilityOf(
      { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
      servers,
    );

    assert.equal(reachability.status, "unreachable", name);
    assert.deepEqual(unmetChecks(reachability), unmet, name);
  });
});

test("読めなかった設定があるときは、届くかどうかを決めずに読めなかったと示す", () => {
  const unreadServer: ServerReadBack = {
    status: "unread",
    reason: "動いている EC2 インスタンスが見つかりません",
  };
  const withoutGroup: LocatedServer = {
    ...located("i-db", PRIVATE_SUBNET.id),
    securityGroup: null,
  };
  const cases: {
    name: string;
    query: ReachabilityQuery;
    servers: Record<string, ServerReadBack>;
    reason: RegExp;
  }[] = [
    {
      name: "送り先が構成に無い",
      query: fromInternetTo("missing01", WEB_PORT),
      servers: CONNECTED,
      reason: /送り先 missing01 は構成の EC2 インスタンスにありません/,
    },
    {
      name: "送り先を読めなかった",
      query: fromInternetTo(WEB_SERVER.id, WEB_PORT),
      servers: { [WEB_SERVER.id]: unreadServer },
      reason: /送り先 web00001 を読めませんでした: 動いている EC2 インスタンスが見つかりません/,
    },
    {
      name: "送り先のグループを読めなかった",
      query: fromInternetTo(DATABASE_SERVER.id, DATABASE_PORT),
      servers: { [DATABASE_SERVER.id]: withoutGroup },
      reason: /送り先 database01 のセキュリティグループを読めませんでした/,
    },
    {
      name: "送り元が構成に無い",
      query: { from: fromInstance("missing01"), to: DATABASE_SERVER.id, port: DATABASE_PORT },
      servers: CONNECTED,
      reason: /送り元 missing01 は構成の EC2 インスタンスにありません/,
    },
    {
      name: "送り元を読めなかった",
      query: { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
      servers: { ...CONNECTED, [WEB_SERVER.id]: unreadServer },
      reason: /送り元 web00001 を読めませんでした/,
    },
    {
      name: "送り元のグループを読めなかった",
      query: { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
      servers: {
        ...CONNECTED,
        [WEB_SERVER.id]: { ...located("i-web", PUBLIC_SUBNET.id), securityGroup: null },
      },
      reason: /送り元 web00001 のセキュリティグループを読めませんでした/,
    },
    {
      name: "何も読めていない",
      query: fromInternetTo(WEB_SERVER.id, WEB_PORT),
      servers: {},
      reason: /送り先 web00001 は構成の EC2 インスタンスにありません/,
    },
  ];
  cases.forEach(({ name, query, servers, reason }) => {
    assert.match(reasonOf(reachabilityOf(query, servers)), reason, name);
  });
});

const CONNECTED_CONFIGURATION = {
  elements: [
    MAIN_VPC,
    PUBLIC_SUBNET,
    PRIVATE_SUBNET,
    { ...WEB_SERVER, publicIp: true },
    DATABASE_SERVER,
  ],
  internet: INTERNET,
  connections: [
    connectionOf("conn0001", FROM_INTERNET, WEB_SERVER.id, WEB_PORT),
    connectionOf("conn0002", fromInstance(WEB_SERVER.id), DATABASE_SERVER.id, DATABASE_PORT),
  ],
};

// 四つめは、Web が 0.0.0.0/0 から 80 を許可しているので、同じ VPC のデータベースからも届く
const QUERIES: ReachabilityQuery[] = [
  fromInternetTo(WEB_SERVER.id, WEB_PORT),
  fromInternetTo(DATABASE_SERVER.id, DATABASE_PORT),
  { from: fromInstance(WEB_SERVER.id), to: DATABASE_SERVER.id, port: DATABASE_PORT },
  { from: fromInstance(DATABASE_SERVER.id), to: WEB_SERVER.id, port: WEB_PORT },
];

test("反映してから読み戻し、お題の構成でインターネットからデータベースへは届かないと判断する", async () => {
  const network = createMemoryPrivateNetwork();

  const { readBack, verdicts } = await reachabilityOfConfiguration(network, {
    configuration: CONNECTED_CONFIGURATION,
    queries: QUERIES,
  });

  assert.ok(Object.values(readBack.applied.elements).every(({ status }) => status === "available"));
  assert.deepEqual(
    verdicts.map(({ reachability }) => reachability.status),
    ["reachable", "unreachable", "reachable", "reachable"],
  );
  assert.deepEqual(
    verdicts.map(({ query }) => query),
    QUERIES,
  );
});

test("反映が止まったら、届くかどうかも決めずに読めなかったと示す", async () => {
  const network = createMemoryPrivateNetwork({ atCall: 0, when: "before" });

  const { verdicts } = await reachabilityOfConfiguration(network, {
    configuration: CONNECTED_CONFIGURATION,
    queries: QUERIES,
  });

  verdicts.forEach(({ reachability }) => {
    assert.match(reasonOf(reachability), /反映が終わらなかったため/);
  });
});

const postReachability = (body: unknown) =>
  createRunnerApp({
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(),
    worldBoss: worldBossDependencies(),
    privateNetwork: createMemoryPrivateNetwork(),
  }).request(`${PRIVATE_DATABASE_API_BASE}/reachability`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("POST /api/private-database/reachability は判断を返し、崩れた組は 400 で断る", async () => {
  const response = await postReachability({
    configuration: CONNECTED_CONFIGURATION,
    queries: QUERIES,
  });
  const refused = await postReachability({
    configuration: CONNECTED_CONFIGURATION,
    queries: [{ from: FROM_INTERNET, to: WEB_SERVER.id, port: 0 }],
  });
  const withoutQueries = await postReachability({ configuration: CONNECTED_CONFIGURATION });

  assert.equal(response.status, 200);
  const { verdicts } = privateDatabaseReachabilitySchema.parse(await response.json());
  assert.deepEqual(
    verdicts.map(({ reachability }) => reachability.status),
    ["reachable", "unreachable", "reachable", "reachable"],
  );
  assert.equal(refused.status, 400);
  assert.equal(withoutQueries.status, 400);
});
