import assert from "node:assert/strict";
import {
  DescribeInstancesCommand,
  DescribeRouteTablesCommand,
  type EC2Client,
  type EC2ClientConfig,
  type Filter,
} from "@aws-sdk/client-ec2";
import type { PrivateDatabaseConfiguration } from "../src/domain/privateDatabase/configuration.ts";
import type {
  LocatedServer,
  PrivateDatabaseReadBack,
} from "../src/domain/privateDatabase/readBack.ts";
import { readBackConfiguration } from "../src/runner/privateDatabase/readBackConfiguration.ts";
import {
  configurationOf,
  contractTest,
  filter,
  fullConfiguration,
  INTERNET_CIDR_BLOCK,
  resourceIdIn,
  type Scenario,
} from "./private_database_contract_scenario.ts";
import { instanceOf } from "./private_database_fixtures.ts";

const locatedIn = (readBack: PrivateDatabaseReadBack, elementId: string): LocatedServer => {
  const server = readBack.servers[elementId];
  assert.ok(server?.status === "located", `${elementId}: ${JSON.stringify(server)}`);
  return server;
};

// 読み戻しとは別に、エミュレーターに直接問い合わせた経路表
const routeTablesWith = async (client: EC2Client, filters: Filter[]) => {
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({ Filters: filters }),
  );
  return RouteTables.map(({ RouteTableId, Routes = [] }) => ({
    routeTableId: RouteTableId,
    internetGatewayIds: Routes.filter(
      ({ DestinationCidrBlock }) => DestinationCidrBlock === INTERNET_CIDR_BLOCK,
    ).map(({ GatewayId }) => GatewayId),
  }));
};

const instanceStateOf = async (client: EC2Client, instanceId: string) => {
  const { Reservations = [] } = await client.send(
    new DescribeInstancesCommand({ InstanceIds: [instanceId] }),
  );
  return Reservations.flatMap(({ Instances = [] }) => Instances).map(({ State }) => State?.Name);
};

// 読み戻しを、二つの実行環境の EC2 に同じ試験で通す。答え合わせは、読み戻しを通さない直接の問い合わせで行う
export const describePrivateDatabaseReadBackContract = (
  implementation: string,
  clientConfig: () => Promise<EC2ClientConfig>,
): void => {
  const contract = (
    name: string,
    body: (
      readBack: (c: PrivateDatabaseConfiguration) => Promise<PrivateDatabaseReadBack>,
      client: EC2Client,
      s: Scenario,
    ) => Promise<void>,
  ) =>
    contractTest(implementation, clientConfig, name, (network, client, s) =>
      body((configuration) => readBackConfiguration(network, configuration), client, s),
    );

  contract(
    "経路表を関連付けたサブネットの EC2 は経路あり、関連付けの無いサブネットの EC2 は VPC のメイン経路表を根拠に経路なし",
    async (readBack, client, s) => {
      const result = await readBack(fullConfiguration(s));

      const publicSubnetId = resourceIdIn(result.applied, s.publicSubnet.id);
      const privateSubnetId = resourceIdIn(result.applied, s.privateSubnet.id);
      const [associated] = await routeTablesWith(client, [
        filter("association.subnet-id", publicSubnetId),
      ]);
      const [main] = await routeTablesWith(client, [
        filter("vpc-id", resourceIdIn(result.applied, s.vpc.id)),
        filter("association.main", "true"),
      ]);
      const [internetGatewayId] = associated?.internetGatewayIds ?? [];
      assert.ok(internetGatewayId?.startsWith("igw-"), JSON.stringify(associated));
      assert.deepEqual(main?.internetGatewayIds, []);
      assert.deepEqual(
        await routeTablesWith(client, [filter("association.subnet-id", privateSubnetId)]),
        [],
      );

      assert.deepEqual(locatedIn(result, s.web.id), {
        status: "located",
        instanceResourceId: resourceIdIn(result.applied, s.web.id),
        subnet: { elementId: s.publicSubnet.id, resourceId: publicSubnetId },
        routeTable: { resourceId: associated?.routeTableId, association: "subnet" },
        internetRoute: { present: true, internetGatewayResourceId: internetGatewayId },
      });
      assert.deepEqual(locatedIn(result, s.database.id), {
        status: "located",
        instanceResourceId: resourceIdIn(result.applied, s.database.id),
        subnet: { elementId: s.privateSubnet.id, resourceId: privateSubnetId },
        routeTable: { resourceId: main?.routeTableId, association: "main" },
        internetRoute: { present: false },
      });
    },
  );

  contract(
    "EC2 を経路のあるサブネットへ移すと、新しいインスタンスで経路ありになり、終了した前のインスタンスは数えない",
    async (readBack, client, s) => {
      const before = await readBack(fullConfiguration(s));
      const movedDatabase = { ...s.database, subnetId: s.publicSubnet.id };

      const after = await readBack(
        configurationOf(s.vpc, s.publicSubnet, s.privateSubnet, s.web, movedDatabase),
      );

      const previous = locatedIn(before, s.database.id);
      const current = locatedIn(after, s.database.id);
      assert.deepEqual(await instanceStateOf(client, previous.instanceResourceId), ["terminated"]);
      assert.equal(current.instanceResourceId, resourceIdIn(after.applied, s.database.id));
      assert.equal(current.subnet.elementId, s.publicSubnet.id);
      assert.deepEqual(current.routeTable, locatedIn(after, s.web.id).routeTable);
      assert.equal(current.internetRoute.present, true);
    },
  );

  contract(
    "同じサブネットに置いた二台は、同じ経路表と同じ経路の有無になる",
    async (readBack, _client, s) => {
      const adminServer = instanceOf(`adm${s.suffix}`, s.privateSubnet.id);
      const result = await readBack(
        configurationOf(s.vpc, s.publicSubnet, s.privateSubnet, s.web, s.database, adminServer),
      );

      const database = locatedIn(result, s.database.id);
      const admin = locatedIn(result, adminServer.id);
      assert.notEqual(admin.instanceResourceId, database.instanceResourceId);
      assert.deepEqual(
        [admin.subnet, admin.routeTable, admin.internetRoute],
        [database.subnet, database.routeTable, { present: false }],
      );
    },
  );
};
