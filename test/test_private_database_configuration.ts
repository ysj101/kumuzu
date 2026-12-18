import assert from "node:assert/strict";
import { test } from "node:test";
import {
  privateDatabaseConfigurationSchema,
  type ConfigurationElement,
  type Ec2Instance,
  type Subnet,
} from "../src/domain/privateDatabase/configuration.ts";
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
    { elements: null },
    { elements: [null] },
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
