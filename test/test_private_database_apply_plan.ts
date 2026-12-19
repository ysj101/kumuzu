import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WITHOUT_CONNECTIONS,
  type ConfigurationElement,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { planApply, type ApplyStep } from "../src/runner/privateDatabase/planApply.ts";
import {
  EMPTY_NETWORK,
  type ObservedInstance,
  type ObservedNetwork,
} from "../src/runner/privateDatabase/privateNetwork.ts";
import {
  DATABASE_SERVER,
  instanceOf,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  subnetOf,
  WEB_SERVER,
} from "./private_database_fixtures.ts";

const live = (
  resourceId: string,
  elementId: string,
  subnetResourceId: string,
): ObservedInstance => ({
  resourceId,
  elementId,
  subnetResourceId,
  state: "live",
});

// PRIVATE_DATABASE_CONFIGURATION をそのまま反映し終えた状態
const APPLIED: ObservedNetwork = {
  vpcs: [{ resourceId: "vpc-main", elementId: MAIN_VPC.id }],
  subnets: [
    {
      resourceId: "subnet-public",
      elementId: PUBLIC_SUBNET.id,
      vpcResourceId: "vpc-main",
      cidrBlock: PUBLIC_SUBNET.cidrBlock,
    },
    {
      resourceId: "subnet-private",
      elementId: PRIVATE_SUBNET.id,
      vpcResourceId: "vpc-main",
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
  ],
  internetGateways: [
    { resourceId: "igw-main", elementId: MAIN_VPC.id, attachedVpcResourceIds: ["vpc-main"] },
  ],
  routeTables: [
    {
      resourceId: "rtb-main",
      elementId: MAIN_VPC.id,
      vpcResourceId: "vpc-main",
      internetGatewayResourceIds: ["igw-main"],
      associations: [{ associationId: "rtbassoc-public", subnetResourceId: "subnet-public" }],
    },
  ],
  instances: [
    live("i-web", WEB_SERVER.id, "subnet-public"),
    live("i-database", DATABASE_SERVER.id, "subnet-private"),
  ],
};

const withElements = (
  replace: (
    elements: PrivateDatabaseConfiguration["elements"],
  ) => PrivateDatabaseConfiguration["elements"],
): PrivateDatabaseConfiguration => ({
  ...WITHOUT_CONNECTIONS,
  elements: replace(PRIVATE_DATABASE_CONFIGURATION.elements),
});

const replacing = (replacement: ConfigurationElement) =>
  withElements((elements) =>
    elements.map((element) => (element.id === replacement.id ? replacement : element)),
  );

const without = (...ids: string[]) =>
  withElements((elements) => elements.filter((element) => !ids.includes(element.id)));

const stepsOf = (configuration: PrivateDatabaseConfiguration, observed: ObservedNetwork) =>
  planApply(configuration, observed).steps;

const INTERNET_ACCESS: ApplyStep[] = [
  { action: "createInternetGateway", vpcId: MAIN_VPC.id },
  { action: "attachInternetGateway", vpcId: MAIN_VPC.id },
  { action: "createRouteTable", vpcId: MAIN_VPC.id },
  { action: "addInternetRoute", vpcId: MAIN_VPC.id },
];

test("何も無いところへは、VPC・サブネット・インターネットへの経路・関連付け・インスタンスの順に作る", () => {
  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, EMPTY_NETWORK), [
    { action: "createVpc", vpcId: MAIN_VPC.id },
    {
      action: "createSubnet",
      subnetId: PUBLIC_SUBNET.id,
      vpcId: MAIN_VPC.id,
      cidrBlock: PUBLIC_SUBNET.cidrBlock,
    },
    {
      action: "createSubnet",
      subnetId: PRIVATE_SUBNET.id,
      vpcId: MAIN_VPC.id,
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
    ...INTERNET_ACCESS,
    { action: "associateRouteTable", subnetId: PUBLIC_SUBNET.id, vpcId: MAIN_VPC.id },
    { action: "runInstance", instanceId: WEB_SERVER.id, subnetId: PUBLIC_SUBNET.id },
    { action: "runInstance", instanceId: DATABASE_SERVER.id, subnetId: PRIVATE_SUBNET.id },
  ]);
});

test("空の構成は何もしない", () => {
  assert.deepEqual(stepsOf({ elements: [], ...WITHOUT_CONNECTIONS }, EMPTY_NETWORK), []);
});

test("インターネットへつなぐサブネットが無い VPC には、インターネットゲートウェイも経路表も作らない", () => {
  const steps = stepsOf(
    replacing({ ...PUBLIC_SUBNET, routesToInternet: false }),
    EMPTY_NETWORK,
  ).map(({ action }) => action);

  assert.deepEqual(steps, [
    "createVpc",
    "createSubnet",
    "createSubnet",
    "runInstance",
    "runInstance",
  ]);
});

test("反映し終えた構成をもう一度反映しても、手順は無く、今あるリソースをそのまま使う", () => {
  const plan = planApply(PRIVATE_DATABASE_CONFIGURATION, APPLIED);

  assert.deepEqual(plan.steps, []);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(plan.existing).map(([kind, ids]) => [kind, Object.fromEntries(ids)]),
    ),
    {
      vpc: { [MAIN_VPC.id]: "vpc-main" },
      subnet: { [PUBLIC_SUBNET.id]: "subnet-public", [PRIVATE_SUBNET.id]: "subnet-private" },
      instance: { [WEB_SERVER.id]: "i-web", [DATABASE_SERVER.id]: "i-database" },
      internetGateway: { [MAIN_VPC.id]: "igw-main" },
      routeTable: { [MAIN_VPC.id]: "rtb-main" },
    },
  );
});

test("名前や座標だけを変えても、手順は無い", () => {
  const moved = withElements((elements) =>
    elements.map((element) =>
      element.kind === "ec2Instance"
        ? { ...element, label: "renamed", position: { x: 500, y: 40 } }
        : { ...element, label: "renamed", bounds: { x: 9, y: 9, width: 600, height: 400 } },
    ),
  );

  assert.deepEqual(stepsOf(moved, APPLIED), []);
});

test("途中まで反映した状態からは、足りないものだけを作る", () => {
  const observed: ObservedNetwork = {
    ...EMPTY_NETWORK,
    vpcs: APPLIED.vpcs,
    subnets: APPLIED.subnets.slice(0, 1),
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    {
      action: "createSubnet",
      subnetId: PRIVATE_SUBNET.id,
      vpcId: MAIN_VPC.id,
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
    ...INTERNET_ACCESS,
    { action: "associateRouteTable", subnetId: PUBLIC_SUBNET.id, vpcId: MAIN_VPC.id },
    { action: "runInstance", instanceId: WEB_SERVER.id, subnetId: PUBLIC_SUBNET.id },
    { action: "runInstance", instanceId: DATABASE_SERVER.id, subnetId: PRIVATE_SUBNET.id },
  ]);
});

test("作っただけで付けていないゲートウェイは付け、経路の無い経路表には経路を足す", () => {
  const observed: ObservedNetwork = {
    ...APPLIED,
    internetGateways: [
      { resourceId: "igw-main", elementId: MAIN_VPC.id, attachedVpcResourceIds: [] },
    ],
    routeTables: APPLIED.routeTables.map((table) => ({ ...table, internetGatewayResourceIds: [] })),
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    { action: "attachInternetGateway", vpcId: MAIN_VPC.id },
    { action: "addInternetRoute", vpcId: MAIN_VPC.id },
  ]);
});

test("消えたゲートウェイへの経路が残る経路表は、経路を足さずに送り先を付け替える", () => {
  const observed: ObservedNetwork = { ...APPLIED, internetGateways: [] };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    { action: "createInternetGateway", vpcId: MAIN_VPC.id },
    { action: "attachInternetGateway", vpcId: MAIN_VPC.id },
    {
      action: "replaceInternetRoute",
      vpcId: MAIN_VPC.id,
      previousInternetGatewayResourceId: "igw-main",
    },
  ]);
});

test("インターネットへの切り替えを外したサブネットからは、経路表の関連付けだけを外す", () => {
  assert.deepEqual(stepsOf(replacing({ ...PUBLIC_SUBNET, routesToInternet: false }), APPLIED), [
    {
      action: "disassociateRouteTable",
      subnetId: PUBLIC_SUBNET.id,
      associationId: "rtbassoc-public",
    },
  ]);
});

test("インターネットへつなぐサブネットを足すと、今の経路表を関連付けるだけで、ゲートウェイは作り直さない", () => {
  assert.deepEqual(stepsOf(replacing({ ...PRIVATE_SUBNET, routesToInternet: true }), APPLIED), [
    { action: "associateRouteTable", subnetId: PRIVATE_SUBNET.id, vpcId: MAIN_VPC.id },
  ]);
});

test("EC2 を別のサブネットへ移すと、前のインスタンスを終了してから、新しいサブネットで起動する", () => {
  assert.deepEqual(stepsOf(replacing({ ...WEB_SERVER, subnetId: PRIVATE_SUBNET.id }), APPLIED), [
    { action: "terminateInstance", resourceId: "i-web", elementId: WEB_SERVER.id, replacing: true },
    { action: "runInstance", instanceId: WEB_SERVER.id, subnetId: PRIVATE_SUBNET.id },
  ]);
});

test("終了しかけのインスタンスは使わず、終了を待ってから起動し直す", () => {
  const observed: ObservedNetwork = {
    ...APPLIED,
    instances: [
      { ...live("i-web", WEB_SERVER.id, "subnet-public"), state: "shuttingDown" },
      live("i-database", DATABASE_SERVER.id, "subnet-private"),
    ],
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    { action: "terminateInstance", resourceId: "i-web", elementId: WEB_SERVER.id, replacing: true },
    { action: "runInstance", instanceId: WEB_SERVER.id, subnetId: PUBLIC_SUBNET.id },
  ]);
});

test("同じ要素のインスタンスが二つあれば、図のサブネットにある一つを残して終了する", () => {
  const observed: ObservedNetwork = {
    ...APPLIED,
    instances: [
      live("i-web-stray", WEB_SERVER.id, "subnet-private"),
      ...APPLIED.instances,
      live("i-web-other-vpc", WEB_SERVER.id, "subnet-old"),
    ],
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    {
      action: "terminateInstance",
      resourceId: "i-web-stray",
      elementId: WEB_SERVER.id,
      replacing: true,
    },
    {
      action: "terminateInstance",
      resourceId: "i-web-other-vpc",
      elementId: WEB_SERVER.id,
      replacing: true,
    },
  ]);
});

test("図から外した EC2 は終了する", () => {
  assert.deepEqual(stepsOf(without(DATABASE_SERVER.id), APPLIED), [
    {
      action: "terminateInstance",
      resourceId: "i-database",
      elementId: DATABASE_SERVER.id,
      replacing: false,
    },
  ]);
});

test("外したサブネットは中のインスタンスを終了してから消し、空いた範囲に新しいサブネットを作る", () => {
  const replacementSubnet = subnetOf("private02", MAIN_VPC.id, PRIVATE_SUBNET.cidrBlock);
  const replacementServer = instanceOf("database02", replacementSubnet.id);
  const configuration = withElements((elements) => [
    ...elements.filter(({ id }) => id !== PRIVATE_SUBNET.id && id !== DATABASE_SERVER.id),
    replacementSubnet,
    replacementServer,
  ]);

  assert.deepEqual(stepsOf(configuration, APPLIED), [
    {
      action: "terminateInstance",
      resourceId: "i-database",
      elementId: DATABASE_SERVER.id,
      replacing: false,
    },
    {
      action: "deleteSubnet",
      resourceId: "subnet-private",
      elementId: PRIVATE_SUBNET.id,
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
    {
      action: "createSubnet",
      subnetId: replacementSubnet.id,
      vpcId: MAIN_VPC.id,
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
    { action: "runInstance", instanceId: replacementServer.id, subnetId: replacementSubnet.id },
  ]);
});

test("図とアドレス範囲が違うサブネットは、中のインスタンスごと作り直す", () => {
  const observed: ObservedNetwork = {
    ...APPLIED,
    subnets: APPLIED.subnets.map((subnet) =>
      subnet.elementId === PRIVATE_SUBNET.id ? { ...subnet, cidrBlock: "10.0.9.0/24" } : subnet,
    ),
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), [
    {
      action: "terminateInstance",
      resourceId: "i-database",
      elementId: DATABASE_SERVER.id,
      replacing: true,
    },
    {
      action: "deleteSubnet",
      resourceId: "subnet-private",
      elementId: PRIVATE_SUBNET.id,
      cidrBlock: "10.0.9.0/24",
    },
    {
      action: "createSubnet",
      subnetId: PRIVATE_SUBNET.id,
      vpcId: MAIN_VPC.id,
      cidrBlock: PRIVATE_SUBNET.cidrBlock,
    },
    { action: "runInstance", instanceId: DATABASE_SERVER.id, subnetId: PRIVATE_SUBNET.id },
  ]);
});

test("図に無い VPC と、その中のサブネット・インスタンスには触れない", () => {
  const observed: ObservedNetwork = {
    ...APPLIED,
    vpcs: [...APPLIED.vpcs, { resourceId: "vpc-old", elementId: "oldvpc01" }],
    subnets: [
      ...APPLIED.subnets,
      {
        resourceId: "subnet-old",
        elementId: "oldsubnet01",
        vpcResourceId: "vpc-old",
        cidrBlock: PUBLIC_SUBNET.cidrBlock,
      },
    ],
    instances: [...APPLIED.instances, live("i-old", "oldserver01", "subnet-old")],
  };

  assert.deepEqual(stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed), []);
  assert.deepEqual(
    stepsOf(
      without(
        MAIN_VPC.id,
        ...APPLIED.subnets.map(({ elementId }) => elementId),
        WEB_SERVER.id,
        DATABASE_SERVER.id,
      ),
      observed,
    ),
    [],
  );
});

test("VPC を作り直すときは、前の VPC に付いたゲートウェイや経路表を使わない", () => {
  const observed: ObservedNetwork = {
    ...EMPTY_NETWORK,
    internetGateways: APPLIED.internetGateways,
    routeTables: APPLIED.routeTables,
  };

  assert.deepEqual(
    stepsOf(PRIVATE_DATABASE_CONFIGURATION, observed).filter(({ action }) =>
      INTERNET_ACCESS.some((step) => step.action === action),
    ),
    INTERNET_ACCESS,
  );
});
