import {
  AssociateRouteTableCommand,
  AttachInternetGatewayCommand,
  AuthorizeSecurityGroupIngressCommand,
  CreateInternetGatewayCommand,
  CreateRouteCommand,
  DeleteRouteCommand,
  ReplaceRouteCommand,
  CreateRouteTableCommand,
  CreateSecurityGroupCommand,
  CreateSubnetCommand,
  CreateVpcCommand,
  DeleteSecurityGroupCommand,
  DeleteSubnetCommand,
  DescribeInstancesCommand,
  DescribeInternetGatewaysCommand,
  DescribeRouteTablesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeVpcsCommand,
  DisassociateRouteTableCommand,
  EC2Client,
  RevokeSecurityGroupIngressCommand,
  RunInstancesCommand,
  TerminateInstancesCommand,
  waitUntilInstanceTerminated,
  type EC2ClientConfig,
  type Instance,
  type InternetGateway,
  type IpPermission,
  type ResourceType,
  type Route,
  type RouteTable,
  type SecurityGroup,
  type Subnet,
  type Tag,
  type TagSpecification,
  type Vpc,
} from "@aws-sdk/client-ec2";
import { reportingUnreachable, type BackendConnection } from "../reportingUnreachable.ts";
import { required } from "../requiredField.ts";
import type { Ingress } from "../../domain/privateDatabase/ingress.ts";
import { ingressOfPermissions, INTERNET_CIDR_BLOCK, TCP_PROTOCOL } from "./ingress.ts";
import {
  ELEMENT_TAG_KEY,
  type InternetRouteReading,
  type ObservedInstance,
  type ObservedInternetGateway,
  type ObservedNetwork,
  type ObservedRouteTable,
  type ObservedSecurityGroup,
  type ObservedSubnet,
  type ObservedVpc,
  type PrivateNetwork,
  type RouteTableReading,
} from "./privateNetwork.ts";

// お題が見るのは置き場所と経路だけで、イメージは使わない。二つの実行環境に共通のイメージは無いが、
// どちらも存在しない ID で起動できる（docs/private-database-verification.md）
const IMAGE_ID = "ami-0abcdef1234567890";
const INSTANCE_TYPE = "t3.micro";
const SINGLE_INSTANCE = 1;
// 起動時にだけ使う網の口。構成図の EC2 は一つずつしか持たない
const PRIMARY_NETWORK_INTERFACE = 0;
// AWS Emulator は終了の直後を shutting-down と返し、終わるまでサブネットを消させない
const TERMINATION_WAIT_SECONDS = 60;
const TERMINATION_POLL_SECONDS = 1;

const BY_ELEMENT_TAG = { Filters: [{ Name: "tag-key", Values: [ELEMENT_TAG_KEY] }] };

const taggedAs = (resourceType: ResourceType, elementId: string): TagSpecification[] => [
  { ResourceType: resourceType, Tags: [{ Key: ELEMENT_TAG_KEY, Value: elementId }] },
];

const elementIdOf = (tags: Tag[] | undefined): string | undefined =>
  tags?.find(({ Key }) => Key === ELEMENT_TAG_KEY)?.Value;

// 要素 ID のタグを持つものだけを、読んだ形に置き換える
const withElementId = <Resource extends { Tags?: Tag[] }, Observed>(
  resources: Resource[] | undefined,
  toObserved: (resource: Resource, elementId: string) => Observed,
): Observed[] =>
  (resources ?? []).flatMap((resource) => {
    const elementId = elementIdOf(resource.Tags);
    return elementId === undefined ? [] : [toObserved(resource, elementId)];
  });

const observedVpc = (vpc: Vpc, elementId: string): ObservedVpc => ({
  resourceId: required(vpc.VpcId, "VpcId"),
  elementId,
});

const observedSubnet = (subnet: Subnet, elementId: string): ObservedSubnet => ({
  resourceId: required(subnet.SubnetId, "SubnetId"),
  elementId,
  vpcResourceId: required(subnet.VpcId, "VpcId"),
  cidrBlock: required(subnet.CidrBlock, "CidrBlock"),
});

const observedInternetGateway = (
  internetGateway: InternetGateway,
  elementId: string,
): ObservedInternetGateway => ({
  resourceId: required(internetGateway.InternetGatewayId, "InternetGatewayId"),
  elementId,
  attachedVpcResourceIds: (internetGateway.Attachments ?? []).flatMap(({ VpcId }) =>
    VpcId === undefined ? [] : [VpcId],
  ),
});

const internetGatewayResourceIdsOf = (routes: Route[] | undefined): string[] =>
  (routes ?? []).flatMap(({ DestinationCidrBlock, GatewayId }) =>
    DestinationCidrBlock === INTERNET_CIDR_BLOCK && GatewayId !== undefined ? [GatewayId] : [],
  );

const observedRouteTable = (routeTable: RouteTable, elementId: string): ObservedRouteTable => ({
  resourceId: required(routeTable.RouteTableId, "RouteTableId"),
  elementId,
  vpcResourceId: required(routeTable.VpcId, "VpcId"),
  internetGatewayResourceIds: internetGatewayResourceIdsOf(routeTable.Routes),
  associations: (routeTable.Associations ?? []).flatMap(({ RouteTableAssociationId, SubnetId }) =>
    RouteTableAssociationId === undefined || SubnetId === undefined
      ? []
      : [{ associationId: RouteTableAssociationId, subnetResourceId: SubnetId }],
  ),
});

const internetRoutesOf = (routes: Route[] | undefined): InternetRouteReading[] =>
  (routes ?? []).flatMap(({ DestinationCidrBlock, GatewayId, State }) =>
    DestinationCidrBlock === INTERNET_CIDR_BLOCK && GatewayId !== undefined
      ? [{ internetGatewayResourceId: GatewayId, state: State === "blackhole" ? State : "active" }]
      : [],
  );

const routeTableReading = (routeTable: RouteTable): RouteTableReading => ({
  resourceId: required(routeTable.RouteTableId, "RouteTableId"),
  vpcResourceId: required(routeTable.VpcId, "VpcId"),
  main: (routeTable.Associations ?? []).some(({ Main }) => Main === true),
  associatedSubnetResourceIds: (routeTable.Associations ?? []).flatMap(({ SubnetId }) =>
    SubnetId === undefined ? [] : [SubnetId],
  ),
  internetRoutes: internetRoutesOf(routeTable.Routes),
});

const readRouteTables = async (
  client: EC2Client,
  vpcResourceIds: string[],
): Promise<RouteTableReading[]> => {
  if (vpcResourceIds.length === 0) return [];
  const { RouteTables = [] } = await client.send(
    new DescribeRouteTablesCommand({ Filters: [{ Name: "vpc-id", Values: vpcResourceIds }] }),
  );
  return RouteTables.map(routeTableReading);
};

const observedSecurityGroup = (
  securityGroup: SecurityGroup,
  elementId: string,
): ObservedSecurityGroup => ({
  resourceId: required(securityGroup.GroupId, "GroupId"),
  elementId,
  vpcResourceId: required(securityGroup.VpcId, "VpcId"),
  ingress: ingressOfPermissions(securityGroup.IpPermissions),
});

// Moto は、網の口で起動したインスタンスの SecurityGroups を空で返し、網の口の Groups にだけ返す
const securityGroupResourceIdsOf = (instance: Instance): string[] => [
  ...new Set(
    [
      ...(instance.SecurityGroups ?? []),
      ...(instance.NetworkInterfaces ?? []).flatMap(({ Groups = [] }) => Groups),
    ].flatMap(({ GroupId }) => (GroupId === undefined ? [] : [GroupId])),
  ),
];

// 終了したものは除く。AWS Emulator は終了したインスタンスの所属を空にし、Moto は残すので、そのまま扱うと環境で結果が変わる
const observedInstances = (instances: Instance[]): ObservedInstance[] =>
  withElementId(
    instances.filter(({ State }) => State?.Name !== "terminated"),
    (instance, elementId) => ({
      resourceId: required(instance.InstanceId, "InstanceId"),
      elementId,
      subnetResourceId: instance.SubnetId ?? null,
      securityGroupResourceIds: securityGroupResourceIdsOf(instance),
      publicIp: instance.PublicIpAddress !== undefined,
      state: instance.State?.Name === "shutting-down" ? "shuttingDown" : "live",
    }),
  );

const observe = async (client: EC2Client): Promise<ObservedNetwork> => {
  const [vpcs, subnets, internetGateways, routeTables, securityGroups, instances] =
    await Promise.all([
      client.send(new DescribeVpcsCommand(BY_ELEMENT_TAG)),
      client.send(new DescribeSubnetsCommand(BY_ELEMENT_TAG)),
      client.send(new DescribeInternetGatewaysCommand(BY_ELEMENT_TAG)),
      client.send(new DescribeRouteTablesCommand(BY_ELEMENT_TAG)),
      client.send(new DescribeSecurityGroupsCommand(BY_ELEMENT_TAG)),
      client.send(new DescribeInstancesCommand(BY_ELEMENT_TAG)),
    ]);
  return {
    vpcs: withElementId(vpcs.Vpcs, observedVpc),
    subnets: withElementId(subnets.Subnets, observedSubnet),
    internetGateways: withElementId(internetGateways.InternetGateways, observedInternetGateway),
    routeTables: withElementId(routeTables.RouteTables, observedRouteTable),
    securityGroups: withElementId(securityGroups.SecurityGroups, observedSecurityGroup),
    instances: observedInstances(
      (instances.Reservations ?? []).flatMap(({ Instances }) => Instances ?? []),
    ),
  };
};

// AWS はグループの名前を VPC ごとに見分けるので、EC2 が別の VPC へ移っても名前はぶつからない
const securityGroupNameOf = (elementId: string): string => `kumuzu-${elementId}`;

const ipPermissionOf = ({ source, port }: Ingress): IpPermission => ({
  IpProtocol: TCP_PROTOCOL,
  FromPort: port,
  ToPort: port,
  ...(source.kind === "internet"
    ? { IpRanges: [{ CidrIp: INTERNET_CIDR_BLOCK }] }
    : { UserIdGroupPairs: [{ GroupId: source.resourceId }] }),
});

const operations = (client: EC2Client): PrivateNetwork => ({
  observe: () => observe(client),
  readRouteTables: (vpcResourceIds) => readRouteTables(client, vpcResourceIds),
  createVpc: async (elementId, cidrBlock) => {
    const { Vpc } = await client.send(
      new CreateVpcCommand({ CidrBlock: cidrBlock, TagSpecifications: taggedAs("vpc", elementId) }),
    );
    return required(Vpc?.VpcId, "VpcId");
  },
  createSubnet: async (elementId, vpcResourceId, cidrBlock) => {
    const { Subnet } = await client.send(
      new CreateSubnetCommand({
        VpcId: vpcResourceId,
        CidrBlock: cidrBlock,
        TagSpecifications: taggedAs("subnet", elementId),
      }),
    );
    return required(Subnet?.SubnetId, "SubnetId");
  },
  createInternetGateway: async (vpcElementId) => {
    const { InternetGateway } = await client.send(
      new CreateInternetGatewayCommand({
        TagSpecifications: taggedAs("internet-gateway", vpcElementId),
      }),
    );
    return required(InternetGateway?.InternetGatewayId, "InternetGatewayId");
  },
  attachInternetGateway: async (internetGatewayResourceId, vpcResourceId) => {
    await client.send(
      new AttachInternetGatewayCommand({
        InternetGatewayId: internetGatewayResourceId,
        VpcId: vpcResourceId,
      }),
    );
  },
  createRouteTable: async (vpcElementId, vpcResourceId) => {
    const { RouteTable } = await client.send(
      new CreateRouteTableCommand({
        VpcId: vpcResourceId,
        TagSpecifications: taggedAs("route-table", vpcElementId),
      }),
    );
    return required(RouteTable?.RouteTableId, "RouteTableId");
  },
  addInternetRoute: async (routeTableResourceId, internetGatewayResourceId) => {
    await client.send(
      new CreateRouteCommand({
        RouteTableId: routeTableResourceId,
        DestinationCidrBlock: INTERNET_CIDR_BLOCK,
        GatewayId: internetGatewayResourceId,
      }),
    );
  },
  replaceInternetRoute: async (routeTableResourceId, internetGatewayResourceId) => {
    const destination = {
      RouteTableId: routeTableResourceId,
      DestinationCidrBlock: INTERNET_CIDR_BLOCK,
    };
    const route = { ...destination, GatewayId: internetGatewayResourceId };
    try {
      await client.send(new ReplaceRouteCommand(route));
    } catch (error) {
      // 固定した WASM 版は ReplaceRoute 未実装。ほかの失敗では経路を消さない。
      if (!(
        error instanceof Error &&
        error.message.includes("operation ReplaceRoute is scaffolded but not implemented")
      ))
        throw error;
      await client.send(new DeleteRouteCommand(destination));
      await client.send(new CreateRouteCommand(route));
    }
  },
  associateRouteTable: async (routeTableResourceId, subnetResourceId) => {
    await client.send(
      new AssociateRouteTableCommand({
        RouteTableId: routeTableResourceId,
        SubnetId: subnetResourceId,
      }),
    );
  },
  disassociateRouteTable: async (associationId) => {
    await client.send(new DisassociateRouteTableCommand({ AssociationId: associationId }));
  },
  terminateInstance: async (instanceResourceId) => {
    await client.send(new TerminateInstancesCommand({ InstanceIds: [instanceResourceId] }));
    await waitUntilInstanceTerminated(
      {
        client,
        maxWaitTime: TERMINATION_WAIT_SECONDS,
        minDelay: TERMINATION_POLL_SECONDS,
        maxDelay: TERMINATION_POLL_SECONDS,
      },
      { InstanceIds: [instanceResourceId] },
    );
  },
  deleteSubnet: async (subnetResourceId) => {
    await client.send(new DeleteSubnetCommand({ SubnetId: subnetResourceId }));
  },
  createSecurityGroup: async (elementId, vpcResourceId) => {
    const { GroupId } = await client.send(
      new CreateSecurityGroupCommand({
        GroupName: securityGroupNameOf(elementId),
        Description: `kumuzu ${elementId}`,
        VpcId: vpcResourceId,
        TagSpecifications: taggedAs("security-group", elementId),
      }),
    );
    return required(GroupId, "GroupId");
  },
  authorizeIngress: async (securityGroupResourceId, ingress) => {
    await client.send(
      new AuthorizeSecurityGroupIngressCommand({
        GroupId: securityGroupResourceId,
        IpPermissions: [ipPermissionOf(ingress)],
      }),
    );
  },
  revokeIngress: async (securityGroupResourceId, ingress) => {
    await client.send(
      new RevokeSecurityGroupIngressCommand({
        GroupId: securityGroupResourceId,
        IpPermissions: [ipPermissionOf(ingress)],
      }),
    );
  },
  deleteSecurityGroup: async (securityGroupResourceId) => {
    await client.send(new DeleteSecurityGroupCommand({ GroupId: securityGroupResourceId }));
  },
  // 上位の SubnetId と網の口は同じ依頼に書けないので、所属もグループも網の口に書く
  runInstance: async ({ elementId, subnetResourceId, securityGroupResourceId, publicIp }) => {
    const { Instances = [] } = await client.send(
      new RunInstancesCommand({
        ImageId: IMAGE_ID,
        InstanceType: INSTANCE_TYPE,
        MinCount: SINGLE_INSTANCE,
        MaxCount: SINGLE_INSTANCE,
        NetworkInterfaces: [
          {
            DeviceIndex: PRIMARY_NETWORK_INTERFACE,
            SubnetId: subnetResourceId,
            Groups: [securityGroupResourceId],
            AssociatePublicIpAddress: publicIp,
          },
        ],
        TagSpecifications: taggedAs("instance", elementId),
      }),
    );
    return required(Instances[0]?.InstanceId, "InstanceId");
  },
});

export type SdkPrivateNetworkDependencies = BackendConnection & {
  // 操作ごとにクライアントを開き、終わったら閉じる
  clientConfig: () => Promise<EC2ClientConfig>;
};

export const createSdkPrivateNetwork = ({
  clientConfig,
  ...connection
}: SdkPrivateNetworkDependencies): PrivateNetwork => {
  const run = <Result>(operation: (network: PrivateNetwork) => Promise<Result>): Promise<Result> =>
    reportingUnreachable(connection, async () => {
      const client = new EC2Client(await clientConfig());
      try {
        return await operation(operations(client));
      } finally {
        client.destroy();
      }
    });
  return {
    observe: () => run((network) => network.observe()),
    readRouteTables: (vpcResourceIds) => run((network) => network.readRouteTables(vpcResourceIds)),
    createVpc: (elementId, cidrBlock) => run((network) => network.createVpc(elementId, cidrBlock)),
    createSubnet: (elementId, vpcResourceId, cidrBlock) =>
      run((network) => network.createSubnet(elementId, vpcResourceId, cidrBlock)),
    createInternetGateway: (vpcElementId) =>
      run((network) => network.createInternetGateway(vpcElementId)),
    attachInternetGateway: (internetGatewayResourceId, vpcResourceId) =>
      run((network) => network.attachInternetGateway(internetGatewayResourceId, vpcResourceId)),
    createRouteTable: (vpcElementId, vpcResourceId) =>
      run((network) => network.createRouteTable(vpcElementId, vpcResourceId)),
    addInternetRoute: (routeTableResourceId, internetGatewayResourceId) =>
      run((network) => network.addInternetRoute(routeTableResourceId, internetGatewayResourceId)),
    replaceInternetRoute: (routeTableResourceId, internetGatewayResourceId) =>
      run((network) =>
        network.replaceInternetRoute(routeTableResourceId, internetGatewayResourceId),
      ),
    associateRouteTable: (routeTableResourceId, subnetResourceId) =>
      run((network) => network.associateRouteTable(routeTableResourceId, subnetResourceId)),
    disassociateRouteTable: (associationId) =>
      run((network) => network.disassociateRouteTable(associationId)),
    terminateInstance: (instanceResourceId) =>
      run((network) => network.terminateInstance(instanceResourceId)),
    deleteSubnet: (subnetResourceId) => run((network) => network.deleteSubnet(subnetResourceId)),
    createSecurityGroup: (elementId, vpcResourceId) =>
      run((network) => network.createSecurityGroup(elementId, vpcResourceId)),
    authorizeIngress: (securityGroupResourceId, ingress) =>
      run((network) => network.authorizeIngress(securityGroupResourceId, ingress)),
    revokeIngress: (securityGroupResourceId, ingress) =>
      run((network) => network.revokeIngress(securityGroupResourceId, ingress)),
    deleteSecurityGroup: (securityGroupResourceId) =>
      run((network) => network.deleteSecurityGroup(securityGroupResourceId)),
    runInstance: (launch) => run((network) => network.runInstance(launch)),
  };
};
