import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  CreateSubnetCommand,
  DeleteSubnetCommand,
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  EC2Client,
  type EC2ClientConfig,
  type Filter,
} from "@aws-sdk/client-ec2";
import type { PrivateDatabaseApplyResult } from "../src/domain/privateDatabase/applyResult.ts";
import type {
  ConfigurationElement,
  PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { applyConfiguration } from "../src/runner/privateDatabase/applyConfiguration.ts";
import { ELEMENT_TAG_KEY } from "../src/runner/privateDatabase/privateNetwork.ts";
import { createSdkPrivateNetwork } from "../src/runner/privateDatabase/sdkPrivateNetwork.ts";
import { deleteVpc } from "./ec2_contract.ts";
import { instanceOf, subnetOf, vpcOf } from "./private_database_fixtures.ts";

const UNIQUE_SUFFIX_LENGTH = 8;
const PUBLIC_CIDR_BLOCK = "10.0.0.0/24";
const PRIVATE_CIDR_BLOCK = "10.0.1.0/24";
const INTERNET_CIDR_BLOCK = "0.0.0.0/0";

// 試験ごとに別の要素 ID を使う。AWS Emulator には前の試験や画面のリソースが残っている
const scenario = () => {
  const suffix = randomUUID().slice(0, UNIQUE_SUFFIX_LENGTH);
  const vpc = vpcOf(`vpc${suffix}`);
  const publicSubnet = subnetOf(`pub${suffix}`, vpc.id, PUBLIC_CIDR_BLOCK, true);
  const privateSubnet = subnetOf(`priv${suffix}`, vpc.id, PRIVATE_CIDR_BLOCK);
  const web = instanceOf(`web${suffix}`, publicSubnet.id);
  const database = instanceOf(`db${suffix}`, privateSubnet.id);
  return { suffix, vpc, publicSubnet, privateSubnet, web, database };
};
type Scenario = ReturnType<typeof scenario>;

const configurationOf = (...elements: ConfigurationElement[]): PrivateDatabaseConfiguration => ({
  elements,
});

const fullConfiguration = (s: Scenario) =>
  configurationOf(s.vpc, s.publicSubnet, s.privateSubnet, s.web, s.database);

const byElements = (elementIds: string[]): { Filters: Filter[] } => ({
  Filters: [{ Name: `tag:${ELEMENT_TAG_KEY}`, Values: elementIds }],
});

const filter = (name: string, value: string): Filter => ({ Name: name, Values: [value] });

// 要素 ID ごとの、タグを付けたリソースの数。インスタンスは終了していないものだけを数える
const countsOf = async (client: EC2Client, s: Scenario) => {
  const subnetIds = [s.publicSubnet.id, s.privateSubnet.id];
  const instanceIds = [s.web.id, s.database.id];
  const [vpcs, subnets, gateways, tables, instances] = await Promise.all([
    client.send(new DescribeVpcsCommand(byElements([s.vpc.id]))),
    client.send(new DescribeSubnetsCommand(byElements(subnetIds))),
    client.send(new DescribeInternetGatewaysCommand(byElements([s.vpc.id]))),
    client.send(new DescribeRouteTablesCommand(byElements([s.vpc.id]))),
    client.send(new DescribeInstancesCommand(byElements(instanceIds))),
  ]);
  return {
    vpcs: vpcs.Vpcs?.length,
    subnets: subnets.Subnets?.length,
    internetGateways: gateways.InternetGateways?.length,
    routeTables: tables.RouteTables?.length,
    liveInstances: (instances.Reservations ?? [])
      .flatMap(({ Instances = [] }) => Instances)
      .filter(({ State }) => State?.Name !== "terminated" && State?.Name !== "shutting-down")
      .length,
  };
};

const liveInstancesOf = async (client: EC2Client, elementId: string) => {
  const { Reservations = [] } = await client.send(
    new DescribeInstancesCommand(byElements([elementId])),
  );
  return Reservations.flatMap(({ Instances = [] }) => Instances)
    .filter(({ State }) => State?.Name !== "terminated" && State?.Name !== "shutting-down")
    .map(({ InstanceId, SubnetId }) => ({ instanceId: InstanceId, subnetId: SubnetId }));
};

const internetRoutesOf = async (client: EC2Client, subnetResourceId: string) => {
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({
      Filters: [filter("association.subnet-id", subnetResourceId)],
    }),
  );
  return RouteTables.flatMap(({ Routes = [] }) =>
    Routes.filter(({ DestinationCidrBlock }) => DestinationCidrBlock === INTERNET_CIDR_BLOCK).map(
      ({ GatewayId }) => GatewayId,
    ),
  );
};

const resourceIdIn = (result: PrivateDatabaseApplyResult, elementId: string): string => {
  const state = result.elements[elementId];
  assert.ok(state?.status === "available", `${elementId}: ${JSON.stringify(state)}`);
  return state.resourceId;
};

const assertAllAvailable = (result: PrivateDatabaseApplyResult): void => {
  Object.entries(result.elements).forEach(([elementId, state]) => {
    assert.equal(state.status, "available", `${elementId}: ${JSON.stringify(state)}`);
  });
};

const vpcResourceIdOf = async (client: EC2Client, vpcElementId: string) => {
  const { Vpcs = [] } = await client.send(new DescribeVpcsCommand(byElements([vpcElementId])));
  return Vpcs.flatMap(({ VpcId }) => (VpcId === undefined ? [] : [VpcId]));
};

// 反映の実行部を、二つの実行環境の EC2 に同じ試験で通す
export const describePrivateDatabaseApplyContract = (
  implementation: string,
  clientConfig: () => Promise<EC2ClientConfig>,
): void => {
  const contract = (
    name: string,
    body: (
      apply: (c: PrivateDatabaseConfiguration) => Promise<PrivateDatabaseApplyResult>,
      client: EC2Client,
      s: Scenario,
    ) => Promise<void>,
  ) => {
    test(`${implementation}: ${name}`, async () => {
      const network = createSdkPrivateNetwork({
        backend: LOCAL_EMULATOR_BACKEND,
        checkHealth: async () => ({ reachable: true }),
        clientConfig,
      });
      const client = new EC2Client(await clientConfig());
      const s = scenario();
      try {
        await body((configuration) => applyConfiguration(network, configuration), client, s);
      } finally {
        await Promise.all(
          (await vpcResourceIdOf(client, s.vpc.id)).map((vpcId) => deleteVpc(client, vpcId)),
        );
        client.destroy();
      }
    });
  };

  contract(
    "同じ構成を二度反映しても、リソースが増えず、同じリソースを示す",
    async (apply, client, s) => {
      const first = await apply(fullConfiguration(s));
      assertAllAvailable(first);
      const created = await countsOf(client, s);

      const second = await apply(fullConfiguration(s));

      assert.deepEqual(created, {
        vpcs: 1,
        subnets: 2,
        internetGateways: 1,
        routeTables: 1,
        liveInstances: 2,
      });
      assert.deepEqual(await countsOf(client, s), created);
      assert.deepEqual(second.steps, []);
      assert.deepEqual(second.elements, first.elements);
    },
  );

  contract(
    "EC2 を別のサブネットへ移すと、同じ要素 ID のインスタンスが新しいサブネットに一つだけ残る",
    async (apply, client, s) => {
      const before = await apply(fullConfiguration(s));
      const movedWeb = { ...s.web, subnetId: s.privateSubnet.id };

      const after = await apply(
        configurationOf(s.vpc, s.publicSubnet, s.privateSubnet, movedWeb, s.database),
      );

      assertAllAvailable(after);
      const web = after.elements[s.web.id];
      assert.ok(web?.status === "available");
      assert.deepEqual(web.replacedResourceIds, [resourceIdIn(before, s.web.id)]);
      assert.deepEqual(await liveInstancesOf(client, s.web.id), [
        { instanceId: web.resourceId, subnetId: resourceIdIn(after, s.privateSubnet.id) },
      ]);
    },
  );

  contract(
    "外したサブネットは中の EC2 ごと消え、空いたアドレス範囲に新しいサブネットを作れる",
    async (apply, client, s) => {
      const before = await apply(fullConfiguration(s));
      const nextSubnet = subnetOf(`next${s.suffix}`, s.vpc.id, PRIVATE_CIDR_BLOCK);
      const nextServer = instanceOf(`new${s.suffix}`, nextSubnet.id);

      const after = await apply(
        configurationOf(s.vpc, s.publicSubnet, s.web, nextSubnet, nextServer),
      );

      assertAllAvailable(after);
      assert.deepEqual(await liveInstancesOf(client, s.database.id), []);
      const { Subnets = [] } = await client.send(
        new DescribeSubnetsCommand({ Filters: [filter("vpc-id", resourceIdIn(after, s.vpc.id))] }),
      );
      assert.deepEqual(
        Subnets.map(({ SubnetId, CidrBlock }) => [SubnetId, CidrBlock]).toSorted(),
        [
          [resourceIdIn(after, s.publicSubnet.id), PUBLIC_CIDR_BLOCK],
          [resourceIdIn(after, nextSubnet.id), PRIVATE_CIDR_BLOCK],
        ].toSorted(),
      );
      assert.notEqual(resourceIdIn(after, nextSubnet.id), resourceIdIn(before, s.privateSubnet.id));
    },
  );

  contract(
    "インターネットへの切り替えで、経路表の関連付けが付き、外れる",
    async (apply, client, s) => {
      const on = await apply(fullConfiguration(s));
      const publicSubnetId = resourceIdIn(on, s.publicSubnet.id);
      const [gatewayId] = await internetRoutesOf(client, publicSubnetId);
      assert.ok(gatewayId?.startsWith("igw-"));
      assert.deepEqual(await internetRoutesOf(client, resourceIdIn(on, s.privateSubnet.id)), []);

      const off = await apply(
        configurationOf(
          s.vpc,
          { ...s.publicSubnet, routesToInternet: false },
          s.privateSubnet,
          s.web,
          s.database,
        ),
      );
      assertAllAvailable(off);
      assert.deepEqual(await internetRoutesOf(client, publicSubnetId), []);

      const again = await apply(fullConfiguration(s));
      assertAllAvailable(again);
      assert.deepEqual(await internetRoutesOf(client, publicSubnetId), [gatewayId]);
      assert.equal((await countsOf(client, s)).internetGateways, 1);
    },
  );

  contract(
    "途中で失敗した反映は、失敗した手順と要素を示し、原因を取り除いて反映し直すと重ならずに揃う",
    async (apply, client, s) => {
      const vpcOnly = await apply(configurationOf(s.vpc));
      const { Subnet } = await client.send(
        new CreateSubnetCommand({
          VpcId: resourceIdIn(vpcOnly, s.vpc.id),
          CidrBlock: PRIVATE_CIDR_BLOCK,
        }),
      );

      const failed = await apply(fullConfiguration(s));

      const failedStep = failed.steps.find(({ outcome }) => outcome === "failed");
      assert.ok(failedStep?.outcome === "failed", JSON.stringify(failed.steps));
      assert.ok(failedStep.description.includes(s.privateSubnet.label));
      assert.equal(failed.elements[s.privateSubnet.id]?.status, "failed");
      assert.equal(failed.elements[s.database.id]?.status, "failed");

      await client.send(new DeleteSubnetCommand({ SubnetId: Subnet?.SubnetId }));
      const retried = await apply(fullConfiguration(s));

      assertAllAvailable(retried);
      assert.deepEqual(await countsOf(client, s), {
        vpcs: 1,
        subnets: 2,
        internetGateways: 1,
        routeTables: 1,
        liveInstances: 2,
      });
    },
  );
};
