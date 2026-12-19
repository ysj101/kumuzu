import {
  isEc2Instance,
  type Ec2Instance,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type {
  LocatedServer,
  SecurityGroupReading,
  ServerReadBack,
} from "../../domain/privateDatabase/readBack.ts";
import type {
  ObservedInstance,
  ObservedNetwork,
  ObservedSecurityGroup,
  ObservedSubnet,
  RouteTableReading,
} from "./privateNetwork.ts";

type Found<Value> = { found: true; value: Value } | { found: false; reason: string };
type RouteTableInUse = {
  table: RouteTableReading;
  association: LocatedServer["routeTable"]["association"];
};

const found = <Value>(value: Value): Found<Value> => ({ found: true, value });
const missing = <Value>(reason: string): Found<Value> => ({ found: false, reason });

// 終了中のインスタンスは数えない。終了したものは読み取りの時点で除いてある
const liveInstanceOf = (
  server: Ec2Instance,
  instances: ObservedInstance[],
): Found<ObservedInstance> => {
  const live = instances.filter(
    ({ elementId, state }) => elementId === server.id && state === "live",
  );
  const [instance, ...others] = live;
  if (instance === undefined) {
    return missing("動いている EC2 インスタンスが見つかりません");
  }
  return others.length === 0
    ? found(instance)
    : missing(
        `同じサーバーの EC2 インスタンスが複数動いています: ${live.map(({ resourceId }) => resourceId).join(", ")}`,
      );
};

const subnetOf = (instance: ObservedInstance, subnets: ObservedSubnet[]): Found<ObservedSubnet> => {
  if (instance.subnetResourceId === null) {
    return missing(`EC2 インスタンス ${instance.resourceId} の所属サブネットが空です`);
  }
  const subnet = subnets.find(({ resourceId }) => resourceId === instance.subnetResourceId);
  return subnet === undefined
    ? missing(`所属サブネット ${instance.subnetResourceId} に要素 ID のタグがありません`)
    : found(subnet);
};

// AWS では、経路表を関連付けていないサブネットは VPC のメイン経路表を使う
const routeTableOf = (
  subnet: ObservedSubnet,
  routeTables: RouteTableReading[],
): Found<RouteTableInUse> => {
  const associated = routeTables.filter(({ associatedSubnetResourceIds }) =>
    associatedSubnetResourceIds.includes(subnet.resourceId),
  );
  const [table, ...others] = associated;
  if (table !== undefined) {
    return others.length === 0
      ? found({ table, association: "subnet" })
      : missing(
          `サブネット ${subnet.resourceId} に経路表が複数関連付いています: ${associated.map(({ resourceId }) => resourceId).join(", ")}`,
        );
  }
  const mainTable = routeTables.find(
    ({ main, vpcResourceId }) => main && vpcResourceId === subnet.vpcResourceId,
  );
  return mainTable === undefined
    ? missing(`サブネット ${subnet.resourceId} が使う経路表が見つかりません`)
    : found({ table: mainTable, association: "main" });
};

// インスタンスが入っている、その EC2 のグループ。読めなければ null にして、許可を推測で埋めない
const securityGroupOf = (
  server: Ec2Instance,
  instance: ObservedInstance,
  securityGroups: ObservedSecurityGroup[],
): SecurityGroupReading | null => {
  const group = securityGroups.find(
    ({ elementId, resourceId }) =>
      elementId === server.id && instance.securityGroupResourceIds.includes(resourceId),
  );
  return group === undefined ? null : { resourceId: group.resourceId, ingress: group.ingress };
};

const readBackServer = (
  server: Ec2Instance,
  observed: ObservedNetwork,
  routeTables: RouteTableReading[],
): ServerReadBack => {
  const instance = liveInstanceOf(server, observed.instances);
  if (!instance.found) return { status: "unread", reason: instance.reason };
  const subnet = subnetOf(instance.value, observed.subnets);
  if (!subnet.found) return { status: "unread", reason: subnet.reason };
  const inUse = routeTableOf(subnet.value, routeTables);
  if (!inUse.found) return { status: "unread", reason: inUse.reason };
  const [internetRoute] = inUse.value.table.internetRoutes;
  return {
    status: "located",
    instanceResourceId: instance.value.resourceId,
    publicIp: instance.value.publicIp,
    subnet: {
      elementId: subnet.value.elementId,
      resourceId: subnet.value.resourceId,
      vpcResourceId: subnet.value.vpcResourceId,
    },
    routeTable: { resourceId: inUse.value.table.resourceId, association: inUse.value.association },
    internetRoute: internetRoute ?? { state: "absent" },
    securityGroup: securityGroupOf(server, instance.value, observed.securityGroups),
  };
};

// 経路表を読む VPC。メイン経路表を探すので、サブネットのある VPC をすべて読む
export const routeTableVpcsOf = (observed: ObservedNetwork): string[] => [
  ...new Set(observed.subnets.map(({ vpcResourceId }) => vpcResourceId)),
];

// 構成の EC2 ごとに、エミュレーターが持つ所属サブネット、そのサブネットが使う経路表の 0.0.0.0/0 の経路、
// パブリック IP、セキュリティグループと受信の許可を示す。所属は図ではなく、読んだインスタンスとサブネットのタグから引く
export const readBackServers = (
  configuration: PrivateDatabaseConfiguration,
  observed: ObservedNetwork,
  routeTables: RouteTableReading[],
): Record<string, ServerReadBack> =>
  Object.fromEntries(
    configuration.elements
      .filter(isEc2Instance)
      .map((server) => [server.id, readBackServer(server, observed, routeTables)]),
  );
