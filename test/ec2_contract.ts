import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  AssociateRouteTableCommand,
  AttachInternetGatewayCommand,
  CreateInternetGatewayCommand,
  CreateRouteCommand,
  CreateRouteTableCommand,
  CreateSubnetCommand,
  CreateTagsCommand,
  CreateVpcCommand,
  DeleteInternetGatewayCommand,
  DeleteRouteTableCommand,
  DeleteSecurityGroupCommand,
  DeleteSubnetCommand,
  DeleteVpcCommand,
  DescribeImagesCommand,
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  DetachInternetGatewayCommand,
  DisassociateRouteTableCommand,
  RevokeSecurityGroupIngressCommand,
  RunInstancesCommand,
  TerminateInstancesCommand,
  waitUntilInstanceTerminated,
  type EC2Client,
  type Filter,
} from "@aws-sdk/client-ec2";

const VPC_CIDR = "10.0.0.0/16";
const PUBLIC_SUBNET_CIDR = "10.0.1.0/24";
const PRIVATE_SUBNET_CIDR = "10.0.2.0/24";
const OUTSIDE_VPC_CIDR = "192.168.0.0/24";
const INTERNET_CIDR = "0.0.0.0/0";
const LOCAL_GATEWAY = "local";
const IMAGE_OWNER = "amazon";
const INSTANCE_TYPE = "t3.micro";
const SINGLE_INSTANCE = 1;
const TERMINATED = "terminated";
const ELEMENT_TAG_KEY = "kumuzu-element-id";
const DEFAULT_SECURITY_GROUP = "default";
const UNIQUE_SUFFIX_LENGTH = 8;
const TERMINATION_WAIT_SECONDS = 30;
const TERMINATION_POLL_SECONDS = 1;

type Network = {
  publicSubnetId: string;
  privateSubnetId: string;
  internetGatewayId: string;
  routeTableId: string;
  associationId: string;
};

const filter = (name: string, value: string): Filter => ({ Name: name, Values: [value] });

const present = <Value>(value: Value | undefined, field: string): Value => {
  if (value === undefined) {
    throw new Error(`応答に ${field} がありません`);
  }
  return value;
};

const route = (destination: string | undefined, gateway: string | undefined): string =>
  `${destination} -> ${gateway}`;

const createVpc = async (client: EC2Client): Promise<string> =>
  present((await client.send(new CreateVpcCommand({ CidrBlock: VPC_CIDR }))).Vpc?.VpcId, "VpcId");

const createSubnet = async (client: EC2Client, vpcId: string, cidrBlock: string): Promise<string> =>
  present(
    (await client.send(new CreateSubnetCommand({ VpcId: vpcId, CidrBlock: cidrBlock }))).Subnet
      ?.SubnetId,
    "SubnetId",
  );

const attachInternetGateway = async (client: EC2Client, vpcId: string): Promise<string> => {
  const { InternetGateway } = await client.send(new CreateInternetGatewayCommand({}));
  const internetGatewayId = present(InternetGateway?.InternetGatewayId, "InternetGatewayId");
  await client.send(
    new AttachInternetGatewayCommand({ InternetGatewayId: internetGatewayId, VpcId: vpcId }),
  );
  return internetGatewayId;
};

const routeToInternet = async (
  client: EC2Client,
  vpcId: string,
  internetGatewayId: string,
  subnetId: string,
): Promise<Pick<Network, "routeTableId" | "associationId">> => {
  const { RouteTable } = await client.send(new CreateRouteTableCommand({ VpcId: vpcId }));
  const routeTableId = present(RouteTable?.RouteTableId, "RouteTableId");
  await client.send(
    new CreateRouteCommand({
      RouteTableId: routeTableId,
      DestinationCidrBlock: INTERNET_CIDR,
      GatewayId: internetGatewayId,
    }),
  );
  const { AssociationId } = await client.send(
    new AssociateRouteTableCommand({ RouteTableId: routeTableId, SubnetId: subnetId }),
  );
  return { routeTableId, associationId: present(AssociationId, "AssociationId") };
};

const createNetwork = async (client: EC2Client, vpcId: string): Promise<Network> => {
  const publicSubnetId = await createSubnet(client, vpcId, PUBLIC_SUBNET_CIDR);
  const privateSubnetId = await createSubnet(client, vpcId, PRIVATE_SUBNET_CIDR);
  const internetGatewayId = await attachInternetGateway(client, vpcId);
  const routing = await routeToInternet(client, vpcId, internetGatewayId, publicSubnetId);
  return { publicSubnetId, privateSubnetId, internetGatewayId, ...routing };
};

// 二つの実行環境で持っているイメージが違うので、その環境にあるものを使う
const anyImageId = async (client: EC2Client): Promise<string> => {
  const { Images = [] } = await client.send(new DescribeImagesCommand({ Owners: [IMAGE_OWNER] }));
  return present(Images[0]?.ImageId, "ImageId");
};

const runInstance = async (client: EC2Client, subnetId: string): Promise<string> => {
  const { Instances = [] } = await client.send(
    new RunInstancesCommand({
      ImageId: await anyImageId(client),
      InstanceType: INSTANCE_TYPE,
      MinCount: SINGLE_INSTANCE,
      MaxCount: SINGLE_INSTANCE,
      SubnetId: subnetId,
    }),
  );
  return present(Instances[0]?.InstanceId, "InstanceId");
};

// AWS Emulator は終了の直後を shutting-down と返し、終わるまでサブネットを消させない
const waitUntilTerminated = async (client: EC2Client, instanceIds: string[]): Promise<void> => {
  await waitUntilInstanceTerminated(
    {
      client,
      maxWaitTime: TERMINATION_WAIT_SECONDS,
      minDelay: TERMINATION_POLL_SECONDS,
      maxDelay: TERMINATION_POLL_SECONDS,
    },
    { InstanceIds: instanceIds },
  );
};

const routesOf = async (client: EC2Client, subnetId: string): Promise<string[]> => {
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({ Filters: [filter("association.subnet-id", subnetId)] }),
  );
  return RouteTables.flatMap(({ Routes = [] }) =>
    Routes.map(({ DestinationCidrBlock, GatewayId }) => route(DestinationCidrBlock, GatewayId)),
  ).toSorted();
};

const placementOf = async (client: EC2Client, instanceId: string) => {
  const { Reservations = [] } = await client.send(
    new DescribeInstancesCommand({ InstanceIds: [instanceId] }),
  );
  return Reservations.flatMap(({ Instances = [] }) =>
    Instances.map(({ SubnetId, VpcId }) => ({ subnetId: SubnetId, vpcId: VpcId })),
  );
};

const terminateInstancesIn = async (client: EC2Client, vpcId: string): Promise<void> => {
  const { Reservations = [] } = await client.send(
    new DescribeInstancesCommand({ Filters: [filter("vpc-id", vpcId)] }),
  );
  const instanceIds = Reservations.flatMap(({ Instances = [] }) =>
    Instances.filter(({ State }) => State?.Name !== TERMINATED).flatMap(({ InstanceId }) =>
      InstanceId === undefined ? [] : [InstanceId],
    ),
  );
  if (instanceIds.length > 0) {
    await client.send(new TerminateInstancesCommand({ InstanceIds: instanceIds }));
    await waitUntilTerminated(client, instanceIds);
  }
};

const deleteRouteTablesIn = async (client: EC2Client, vpcId: string): Promise<void> => {
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({ Filters: [filter("vpc-id", vpcId)] }),
  );
  const added = RouteTables.filter(
    ({ Associations = [] }) => !Associations.some(({ Main }) => Main),
  );
  for (const { RouteTableId, Associations = [] } of added) {
    for (const { RouteTableAssociationId } of Associations) {
      await client.send(
        new DisassociateRouteTableCommand({ AssociationId: RouteTableAssociationId }),
      );
    }
    await client.send(new DeleteRouteTableCommand({ RouteTableId }));
  }
};

const deleteInternetGatewaysOf = async (client: EC2Client, vpcId: string): Promise<void> => {
  const { InternetGateways = [] } = await client.send(
    new DescribeInternetGatewaysCommand({ Filters: [filter("attachment.vpc-id", vpcId)] }),
  );
  for (const { InternetGatewayId } of InternetGateways) {
    await client.send(new DetachInternetGatewayCommand({ InternetGatewayId, VpcId: vpcId }));
    await client.send(new DeleteInternetGatewayCommand({ InternetGatewayId }));
  }
};

const deleteSubnetsIn = async (client: EC2Client, vpcId: string): Promise<void> => {
  const { Subnets = [] } = await client.send(
    new DescribeSubnetsCommand({ Filters: [filter("vpc-id", vpcId)] }),
  );
  for (const { SubnetId } of Subnets) {
    await client.send(new DeleteSubnetCommand({ SubnetId }));
  }
};

// 既定のグループは消せない。互いを参照し合うグループを消せるよう、規則を取り消してから消す
const deleteSecurityGroupsIn = async (client: EC2Client, vpcId: string): Promise<void> => {
  const { SecurityGroups = [] } = await client.send(
    new DescribeSecurityGroupsCommand({ Filters: [filter("vpc-id", vpcId)] }),
  );
  const added = SecurityGroups.filter(({ GroupName }) => GroupName !== DEFAULT_SECURITY_GROUP);
  for (const { GroupId, IpPermissions = [] } of added) {
    if (IpPermissions.length > 0) {
      await client.send(new RevokeSecurityGroupIngressCommand({ GroupId, IpPermissions }));
    }
  }
  for (const { GroupId } of added) {
    await client.send(new DeleteSecurityGroupCommand({ GroupId }));
  }
};

// AWS Emulator には前回の実行の要素が残り、中身のある VPC は消せないので、中身を依存の逆順に消してから消す
export const deleteVpc = async (client: EC2Client, vpcId: string): Promise<void> => {
  await terminateInstancesIn(client, vpcId);
  await deleteSecurityGroupsIn(client, vpcId);
  await deleteRouteTablesIn(client, vpcId);
  await deleteInternetGatewaysOf(client, vpcId);
  await deleteSubnetsIn(client, vpcId);
  await client.send(new DeleteVpcCommand({ VpcId: vpcId }));
};

// 「注文データベースをインターネットから隠す」が使う EC2 の操作を、二つの実行環境に同じ検証で通す
export const describeEc2Contract = (
  implementation: string,
  openClient: () => Promise<EC2Client>,
): void => {
  const contract = (name: string, body: (client: EC2Client, vpcId: string) => Promise<void>) => {
    test(`${implementation}: ${name}`, async () => {
      const client = await openClient();
      const vpcId = await createVpc(client);
      try {
        await body(client, vpcId);
      } finally {
        await deleteVpc(client, vpcId);
      }
    });
  };

  contract(
    "VPC の範囲内のサブネットは作れ、範囲外のアドレスは InvalidSubnet.Range で断られる",
    async (client, vpcId) => {
      const subnetId = await createSubnet(client, vpcId, PUBLIC_SUBNET_CIDR);

      await assert.rejects(createSubnet(client, vpcId, OUTSIDE_VPC_CIDR), {
        name: "InvalidSubnet.Range",
      });
      const { Subnets = [] } = await client.send(
        new DescribeSubnetsCommand({ Filters: [filter("vpc-id", vpcId)] }),
      );
      assert.deepEqual(
        Subnets.map(({ SubnetId, CidrBlock }) => [SubnetId, CidrBlock]),
        [[subnetId, PUBLIC_SUBNET_CIDR]],
      );
    },
  );

  contract(
    "インターネットゲートウェイへの経路は、経路表を関連付けたサブネットだけがサブネットで絞って読み戻せる",
    async (client, vpcId) => {
      const network = await createNetwork(client, vpcId);

      const { InternetGateways = [] } = await client.send(
        new DescribeInternetGatewaysCommand({ InternetGatewayIds: [network.internetGatewayId] }),
      );
      assert.deepEqual(
        InternetGateways.flatMap(({ Attachments = [] }) => Attachments.map(({ VpcId }) => VpcId)),
        [vpcId],
      );
      assert.deepEqual(
        await routesOf(client, network.publicSubnetId),
        [
          route(VPC_CIDR, LOCAL_GATEWAY),
          route(INTERNET_CIDR, network.internetGatewayId),
        ].toSorted(),
      );
      assert.deepEqual(await routesOf(client, network.privateSubnetId), []);
    },
  );

  contract(
    "経路表の関連付けを外すと、サブネットで絞っても経路表が返らない",
    async (client, vpcId) => {
      const network = await createNetwork(client, vpcId);

      await client.send(
        new DisassociateRouteTableCommand({ AssociationId: network.associationId }),
      );

      assert.deepEqual(await routesOf(client, network.publicSubnetId), []);
    },
  );

  contract(
    "サブネットを指定して起動したサーバーは、そのサブネットに所属し、終了できる",
    async (client, vpcId) => {
      const subnetId = await createSubnet(client, vpcId, PRIVATE_SUBNET_CIDR);
      const instanceId = await runInstance(client, subnetId);

      assert.deepEqual(await placementOf(client, instanceId), [{ subnetId, vpcId }]);
      const { TerminatingInstances = [] } = await client.send(
        new TerminateInstancesCommand({ InstanceIds: [instanceId] }),
      );
      assert.deepEqual(
        TerminatingInstances.map(({ InstanceId }) => InstanceId),
        [instanceId],
      );
      await waitUntilTerminated(client, [instanceId]);
    },
  );

  contract("タグで絞った Describe は、そのタグを付けた要素だけを返す", async (client, vpcId) => {
    const network = await createNetwork(client, vpcId);
    const instanceId = await runInstance(client, network.privateSubnetId);
    const elementId = `contract-${randomUUID().slice(0, UNIQUE_SUFFIX_LENGTH)}`;
    const tagged = [
      vpcId,
      network.publicSubnetId,
      network.internetGatewayId,
      network.routeTableId,
      instanceId,
    ];

    await client.send(
      new CreateTagsCommand({
        Resources: tagged,
        Tags: [{ Key: ELEMENT_TAG_KEY, Value: elementId }],
      }),
    );

    const byElement = { Filters: [filter(`tag:${ELEMENT_TAG_KEY}`, elementId)] };
    const [vpcs, subnets, internetGateways, routeTables, instances] = await Promise.all([
      client.send(new DescribeVpcsCommand(byElement)),
      client.send(new DescribeSubnetsCommand(byElement)),
      client.send(new DescribeInternetGatewaysCommand(byElement)),
      client.send(new DescribeRouteTablesCommand(byElement)),
      client.send(new DescribeInstancesCommand(byElement)),
    ]);
    assert.deepEqual(
      [
        vpcs.Vpcs?.map(({ VpcId }) => VpcId),
        subnets.Subnets?.map(({ SubnetId }) => SubnetId),
        internetGateways.InternetGateways?.map(({ InternetGatewayId }) => InternetGatewayId),
        routeTables.RouteTables?.map(({ RouteTableId }) => RouteTableId),
        instances.Reservations?.flatMap(({ Instances = [] }) =>
          Instances.map(({ InstanceId }) => InstanceId),
        ),
      ],
      tagged.map((id) => [id]),
    );
  });
};
