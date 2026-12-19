import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WITHOUT_CONNECTIONS,
  isEc2Instance,
  privateDatabaseConfigurationSchema,
  type ConfigurationElement,
  type Ec2Instance,
  type Subnet,
} from "../src/domain/privateDatabase/configuration.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  FROM_INTERNET,
  fromInstance,
  INTERNET,
  instanceOf,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  subnetOf,
  vpcOf,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

const isAccepted = (configuration: unknown): boolean =>
  privateDatabaseConfigurationSchema.safeParse(configuration).success;

const problemsOf = (configuration: unknown): string[] =>
  privateDatabaseConfigurationSchema
    .safeParse(configuration)
    .error?.issues.map((issue) => issue.message) ?? [];

const withElements = (...elements: unknown[]) => ({ elements });

const assertRejectedFor = (configuration: unknown, elementId: string): void => {
  const problems = problemsOf(configuration);
  assert.ok(
    problems.some((problem) => problem.includes(elementId)),
    `${elementId} についての指摘がありません: ${problems.join(" / ")}`,
  );
};

// 判定が変わると左辺の true / false と合わなくなり、pnpm typecheck が落ちる
type Accepts<Target, Candidate> = [Candidate] extends [Target] ? true : false;

test("Web とデータベースを別のサブネットに置いた構成と、空の構成を受け入れる", () => {
  assert.ok(isAccepted(PRIVATE_DATABASE_CONFIGURATION));
  assert.ok(isAccepted(withElements()));
  assert.ok(isAccepted(withElements(MAIN_VPC)));
  assert.ok(isAccepted(withElements(MAIN_VPC, PRIVATE_SUBNET)));
});

test("別の VPC なら同じアドレス範囲のサブネットを置ける", () => {
  const otherVpc = vpcOf("vpc00002");

  assert.ok(
    isAccepted(
      withElements(
        MAIN_VPC,
        otherVpc,
        PUBLIC_SUBNET,
        subnetOf("other001", otherVpc.id, PUBLIC_SUBNET.cidrBlock),
      ),
    ),
  );
});

test("所属先を欠いたサブネットと EC2 インスタンスは型の上で作れない", () => {
  const verdicts = [
    true satisfies Accepts<ConfigurationElement, Subnet>,
    false satisfies Accepts<ConfigurationElement, Omit<Subnet, "vpcId">>,
    false satisfies Accepts<ConfigurationElement, Omit<Subnet, "vpcId"> & { vpcId: null }>,
    true satisfies Accepts<ConfigurationElement, Ec2Instance>,
    false satisfies Accepts<ConfigurationElement, Omit<Ec2Instance, "subnetId">>,
    false satisfies Accepts<
      ConfigurationElement,
      Omit<Ec2Instance, "subnetId"> & { subnetId: null }
    >,
  ];

  assert.deepEqual(verdicts, [true, false, false, true, false, false]);
});

test("所属先の項目が無い、または null のサブネットと EC2 インスタンスを拒否する", () => {
  const withoutField = (element: object, field: string) =>
    Object.fromEntries(Object.entries(element).filter(([key]) => key !== field));

  [
    withElements(MAIN_VPC, withoutField(PRIVATE_SUBNET, "vpcId")),
    withElements(MAIN_VPC, { ...PRIVATE_SUBNET, vpcId: null }),
    withElements(MAIN_VPC, PRIVATE_SUBNET, withoutField(DATABASE_SERVER, "subnetId")),
    withElements(MAIN_VPC, PRIVATE_SUBNET, { ...DATABASE_SERVER, subnetId: null }),
  ].forEach((configuration) => {
    assert.equal(isAccepted(configuration), false);
  });
});

test("所属先が構成に無いサブネットと EC2 インスタンスを拒否する", () => {
  assertRejectedFor(
    withElements(MAIN_VPC, { ...PRIVATE_SUBNET, vpcId: "gone0001" }),
    PRIVATE_SUBNET.id,
  );
  assertRejectedFor(withElements(PRIVATE_SUBNET), PRIVATE_SUBNET.id);
  assertRejectedFor(
    withElements(MAIN_VPC, PRIVATE_SUBNET, { ...DATABASE_SERVER, subnetId: "gone0001" }),
    DATABASE_SERVER.id,
  );
  assertRejectedFor(withElements(MAIN_VPC, DATABASE_SERVER), DATABASE_SERVER.id);
});

test("所属先の種類が違うサブネットと EC2 インスタンスを拒否する", () => {
  const nestedSubnet = { ...PUBLIC_SUBNET, vpcId: PRIVATE_SUBNET.id };
  const subnetInsideInstance = { ...PUBLIC_SUBNET, vpcId: DATABASE_SERVER.id };
  const instanceInVpc = { ...WEB_SERVER, subnetId: MAIN_VPC.id };
  const instanceInInstance = { ...WEB_SERVER, subnetId: DATABASE_SERVER.id };

  assertRejectedFor(withElements(MAIN_VPC, PRIVATE_SUBNET, nestedSubnet), PUBLIC_SUBNET.id);
  assertRejectedFor(
    withElements(MAIN_VPC, PRIVATE_SUBNET, DATABASE_SERVER, subnetInsideInstance),
    PUBLIC_SUBNET.id,
  );
  assertRejectedFor(withElements(MAIN_VPC, instanceInVpc), WEB_SERVER.id);
  assertRejectedFor(
    withElements(MAIN_VPC, PRIVATE_SUBNET, DATABASE_SERVER, instanceInInstance),
    WEB_SERVER.id,
  );
});

test("要素の ID が種類をまたいで重複していれば拒否する", () => {
  assertRejectedFor(withElements(MAIN_VPC, { ...PRIVATE_SUBNET, id: MAIN_VPC.id }), MAIN_VPC.id);
  assertRejectedFor(
    withElements(MAIN_VPC, PRIVATE_SUBNET, DATABASE_SERVER, {
      ...WEB_SERVER,
      id: DATABASE_SERVER.id,
    }),
    DATABASE_SERVER.id,
  );
  assertRejectedFor(withElements(MAIN_VPC, { ...MAIN_VPC, label: "別名" }), MAIN_VPC.id);
});

test("同じ VPC の中でアドレス範囲が重なるサブネットを拒否する", () => {
  const sameRange = subnetOf("private02", MAIN_VPC.id, PRIVATE_SUBNET.cidrBlock);

  assertRejectedFor(withElements(MAIN_VPC, PRIVATE_SUBNET, sameRange), PRIVATE_SUBNET.cidrBlock);
});

test("VPC の範囲を区切った区画だけをサブネットのアドレス範囲として受け入れる", () => {
  const withRange = (cidrBlock: unknown) =>
    withElements(MAIN_VPC, { ...PRIVATE_SUBNET, cidrBlock });
  const outsideOrMisaligned = [
    "10.0.256.0/24",
    "10.1.0.0/24",
    "192.168.0.0/24",
    "10.0.0.0/16",
    "10.0.0.0/25",
    "10.0.0.0/23",
    "10.0.1.5/24",
    "10.0.01.0/24",
    " 10.0.1.0/24",
    "",
    "not-a-cidr",
    null,
    167772160,
  ];

  assert.ok(isAccepted(withRange("10.0.0.0/24")));
  assert.ok(isAccepted(withRange("10.0.255.0/24")));
  outsideOrMisaligned.forEach((cidrBlock) => {
    assert.equal(isAccepted(withRange(cidrBlock)), false, String(cidrBlock));
  });
});

test("形の崩れた入力を拒否する", () => {
  const malformed = [
    null,
    "elements",
    {},
    { elements: null, ...WITHOUT_CONNECTIONS },
    { elements: [null], ...WITHOUT_CONNECTIONS },
    withElements({ ...MAIN_VPC, kind: "natGateway" }),
    withElements({ ...MAIN_VPC, kind: undefined }),
    withElements({ ...MAIN_VPC, id: "VPC-0001" }),
    withElements({ ...MAIN_VPC, label: undefined }),
    withElements({ ...MAIN_VPC, bounds: undefined }),
    withElements({ ...MAIN_VPC, bounds: { ...MAIN_VPC.bounds, width: 0 } }),
    withElements({ ...MAIN_VPC, bounds: { ...MAIN_VPC.bounds, height: -1 } }),
    withElements({ ...MAIN_VPC, bounds: { ...MAIN_VPC.bounds, x: Number.NaN } }),
    withElements(MAIN_VPC, { ...PRIVATE_SUBNET, routesToInternet: "yes" }),
    withElements(MAIN_VPC, PRIVATE_SUBNET, { ...DATABASE_SERVER, position: undefined }),
    withElements(MAIN_VPC, PRIVATE_SUBNET, instanceOf("db", PRIVATE_SUBNET.id)),
  ];

  malformed.forEach((configuration) => {
    assert.equal(isAccepted(configuration), false, JSON.stringify(configuration));
  });
});

const HTTPS_PORT = 443;
const VPC_AS_SOURCE = MAIN_VPC.id;
const POSTGRES_PORT = 5432;
const WEB_FROM_INTERNET = connectionOf("conn0001", FROM_INTERNET, WEB_SERVER.id, HTTPS_PORT);
const DATABASE_FROM_WEB = connectionOf(
  "conn0002",
  fromInstance(WEB_SERVER.id),
  DATABASE_SERVER.id,
  POSTGRES_PORT,
);

const withConnections = (...connections: unknown[]) => ({
  ...PRIVATE_DATABASE_CONFIGURATION,
  internet: INTERNET,
  connections,
});

test("インターネットから Web、Web からデータベースへの接続と、パブリック IP を受け入れる", () => {
  const parsed = privateDatabaseConfigurationSchema.parse({
    ...withConnections(WEB_FROM_INTERNET, DATABASE_FROM_WEB),
    elements: PRIVATE_DATABASE_CONFIGURATION.elements.map((element) =>
      element.id === WEB_SERVER.id ? { ...WEB_SERVER, publicIp: true } : element,
    ),
  });

  assert.deepEqual(parsed.connections, [WEB_FROM_INTERNET, DATABASE_FROM_WEB]);
  assert.deepEqual(parsed.internet, INTERNET);
  assert.equal(parsed.elements.find(({ id }) => id === WEB_SERVER.id)?.kind, "ec2Instance");
});

test("接続もパブリック IP も持たない構成は、接続なし・パブリック IP なしとして読む", () => {
  const legacyWeb = {
    kind: WEB_SERVER.kind,
    id: WEB_SERVER.id,
    label: WEB_SERVER.label,
    position: WEB_SERVER.position,
    subnetId: WEB_SERVER.subnetId,
  };
  const parsed = privateDatabaseConfigurationSchema.parse(
    withElements(MAIN_VPC, PUBLIC_SUBNET, legacyWeb),
  );

  assert.equal(parsed.internet, null);
  assert.deepEqual(parsed.connections, []);
  assert.deepEqual(
    parsed.elements.filter(isEc2Instance).map(({ publicIp }) => publicIp),
    [false],
  );
});

test("送り先や送り元の EC2 が無い接続と、自分への接続を拒否する", () => {
  assertRejectedFor(
    withConnections(connectionOf("conn0003", FROM_INTERNET, "missing1", HTTPS_PORT)),
    "missing1",
  );
  assertRejectedFor(
    withConnections(
      connectionOf("conn0004", fromInstance("missing2"), DATABASE_SERVER.id, POSTGRES_PORT),
    ),
    "missing2",
  );
  assertRejectedFor(
    withConnections(
      connectionOf("conn0005", fromInstance(VPC_AS_SOURCE), DATABASE_SERVER.id, POSTGRES_PORT),
    ),
    VPC_AS_SOURCE,
  );
  assertRejectedFor(
    withConnections(
      connectionOf("conn0006", fromInstance(WEB_SERVER.id), WEB_SERVER.id, HTTPS_PORT),
    ),
    "conn0006",
  );
});

test("インターネットを置かずに、インターネットからの接続は置けない", () => {
  assertRejectedFor(
    { ...withConnections(WEB_FROM_INTERNET), internet: null },
    WEB_FROM_INTERNET.id,
  );
  assert.ok(isAccepted({ ...withConnections(DATABASE_FROM_WEB), internet: null }));
});

test("送り元・送り先・ポートが同じ接続の重複と、接続と要素の ID の重複を拒否する", () => {
  const sameRoute = { ...DATABASE_FROM_WEB, id: "conn0007" };
  assert.ok(
    problemsOf(withConnections(DATABASE_FROM_WEB, sameRoute)).some((problem) =>
      problem.includes("同じ接続"),
    ),
  );
  assert.ok(isAccepted(withConnections(DATABASE_FROM_WEB, { ...sameRoute, port: HTTPS_PORT })));
  assertRejectedFor(withConnections({ ...DATABASE_FROM_WEB, id: WEB_SERVER.id }), WEB_SERVER.id);
});

test("ポートは 1 から 65535 までの整数だけを受け入れる", () => {
  const withPort = (port: unknown) => withConnections({ ...DATABASE_FROM_WEB, port });

  assert.ok(isAccepted(withPort(1)));
  assert.ok(isAccepted(withPort(65535)));
  [0, 65536, -1, 1.5, "443", null, Number.NaN].forEach((port) => {
    assert.equal(isAccepted(withPort(port)), false, String(port));
  });
});

test("形の崩れた接続とインターネットを拒否する", () => {
  [
    { ...DATABASE_FROM_WEB, from: { kind: "vpc", id: MAIN_VPC.id } },
    { ...DATABASE_FROM_WEB, from: "internet" },
    { ...DATABASE_FROM_WEB, to: undefined },
    { ...DATABASE_FROM_WEB, id: "NOT-AN-ID" },
  ].forEach((connection) => {
    assert.equal(isAccepted(withConnections(connection)), false, JSON.stringify(connection));
  });
  assert.equal(isAccepted({ ...withConnections(), internet: { position: { x: "0" } } }), false);
  assert.equal(isAccepted({ ...withConnections(), connections: null }), false);
});
