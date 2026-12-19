import assert from "node:assert/strict";
import {
  CreateSubnetCommand,
  DeleteInternetGatewayCommand,
  DeleteSubnetCommand,
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  DetachInternetGatewayCommand,
  type EC2Client,
  type EC2ClientConfig,
} from "@aws-sdk/client-ec2";
import type { PrivateDatabaseApplyResult } from "../src/domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseConfiguration } from "../src/domain/privateDatabase/configuration.ts";
import { applyConfiguration } from "../src/runner/privateDatabase/applyConfiguration.ts";
import {
  byElements,
  configurationOf,
  contractTest,
  filter,
  fullConfiguration,
  INTERNET_CIDR_BLOCK,
  PRIVATE_CIDR_BLOCK,
  PUBLIC_CIDR_BLOCK,
  resourceIdIn,
  type Scenario,
} from "./private_database_contract_scenario.ts";
import { instanceOf, subnetOf } from "./private_database_fixtures.ts";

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

const internetRouteStatesOf = async (client: EC2Client, subnetResourceId: string) => {
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({
      Filters: [filter("association.subnet-id", subnetResourceId)],
    }),
  );
  return RouteTables.flatMap(({ Routes = [] }) =>
    Routes.filter(({ DestinationCidrBlock }) => DestinationCidrBlock === INTERNET_CIDR_BLOCK).map(
      ({ GatewayId, State }) => ({ gatewayId: GatewayId, state: State }),
    ),
  );
};

const internetGatewayIdsOf = async (client: EC2Client, s: Scenario) => {
  const { InternetGateways = [] } = await client.send(
    new DescribeInternetGatewaysCommand(byElements([s.vpc.id])),
  );
  return InternetGateways.map(({ InternetGatewayId }) => InternetGatewayId);
};

const assertAllAvailable = (result: PrivateDatabaseApplyResult): void => {
  Object.entries(result.elements).forEach(([elementId, state]) => {
    assert.equal(state.status, "available", `${elementId}: ${JSON.stringify(state)}`);
  });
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
  ) =>
    contractTest(implementation, clientConfig, name, (network, client, s) =>
      body((configuration) => applyConfiguration(network, configuration), client, s),
    );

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
    "kumuzu のゲートウェイを外から外して消しても、反映し直すと新しいゲートウェイへ経路を付け替えて揃う",
    async (apply, client, s) => {
      const before = await apply(fullConfiguration(s));
      const vpcId = resourceIdIn(before, s.vpc.id);
      const [removedGatewayId] = await internetGatewayIdsOf(client, s);
      assert.ok(removedGatewayId !== undefined);
      await client.send(
        new DetachInternetGatewayCommand({ InternetGatewayId: removedGatewayId, VpcId: vpcId }),
      );
      await client.send(new DeleteInternetGatewayCommand({ InternetGatewayId: removedGatewayId }));

      const after = await apply(fullConfiguration(s));

      assertAllAvailable(after);
      assert.ok(
        after.steps.every(({ outcome }) => outcome === "done"),
        JSON.stringify(after.steps),
      );
      const [gatewayId] = await internetGatewayIdsOf(client, s);
      assert.notEqual(gatewayId, removedGatewayId);
      assert.deepEqual(
        await internetRouteStatesOf(client, resourceIdIn(after, s.publicSubnet.id)),
        [{ gatewayId, state: "active" }],
      );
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
