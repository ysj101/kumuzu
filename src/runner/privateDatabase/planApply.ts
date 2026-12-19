import {
  isEc2Instance,
  isSubnet,
  isVpc,
  type Connection,
  type ConnectionSource,
  type Ec2Instance,
  type PrivateDatabaseConfiguration,
  type Subnet,
  type Vpc,
} from "../../domain/privateDatabase/configuration.ts";
import { INTERNET_SOURCE, type Ingress } from "../../domain/privateDatabase/ingress.ts";
import { extraIngress, hasIngress } from "./ingress.ts";
import type {
  ObservedInstance,
  ObservedInternetGateway,
  ObservedNetwork,
  ObservedRouteTable,
  ObservedSecurityGroup,
} from "./privateNetwork.ts";

export type ResourceKind =
  "vpc" | "subnet" | "instance" | "internetGateway" | "routeTable" | "securityGroup";

// 要素 ID から AWS のリソース ID を引く。internetGateway と routeTable のキーは、それを持つ VPC の要素 ID、
// securityGroup のキーは、それを持つ EC2 の要素 ID
export type ResourceIds = Record<ResourceKind, ReadonlyMap<string, string>>;

// vpcId・subnetId・instanceId は構成の要素 ID。図に無いリソースを片付ける手順だけが AWS の ID を持つ
export type ApplyStep =
  | {
      action: "revokeIngress";
      elementId: string;
      securityGroupResourceId: string;
      ingress: Ingress;
    }
  | { action: "terminateInstance"; resourceId: string; elementId: string; replacing: boolean }
  | { action: "deleteSecurityGroup"; resourceId: string; elementId: string }
  | { action: "disassociateRouteTable"; subnetId: string; associationId: string }
  | { action: "deleteSubnet"; resourceId: string; elementId: string; cidrBlock: string }
  | { action: "createVpc"; vpcId: string }
  | { action: "createSubnet"; subnetId: string; vpcId: string; cidrBlock: string }
  | { action: "createInternetGateway"; vpcId: string }
  | { action: "attachInternetGateway"; vpcId: string }
  | { action: "createRouteTable"; vpcId: string }
  | { action: "addInternetRoute"; vpcId: string }
  | { action: "replaceInternetRoute"; vpcId: string; previousInternetGatewayResourceId: string }
  | { action: "associateRouteTable"; subnetId: string; vpcId: string }
  | { action: "createSecurityGroup"; instanceId: string; vpcId: string }
  | { action: "authorizeIngress"; instanceId: string; from: ConnectionSource; port: number }
  | { action: "runInstance"; instanceId: string; subnetId: string; publicIp: boolean };

// existing は今あって図のとおりのもの。steps を順に実行すると、図にあるものが残りも含めて揃う
export type ApplyPlan = { existing: ResourceIds; steps: ApplyStep[] };

type Desired = {
  vpcs: Vpc[];
  subnets: Subnet[];
  instances: Ec2Instance[];
  connections: Connection[];
};

type Matched = {
  vpcs: ReadonlyMap<string, string>;
  subnets: ReadonlyMap<string, string>;
  instances: ReadonlyMap<string, string>;
  internetGateways: ReadonlyMap<string, ObservedInternetGateway>;
  routeTables: ReadonlyMap<string, ObservedRouteTable>;
  securityGroups: ReadonlyMap<string, ObservedSecurityGroup>;
};

const matchedBy = <Element extends { id: string }, Found>(
  elements: Element[],
  find: (element: Element) => Found | undefined,
): ReadonlyMap<string, Found> =>
  new Map(
    elements.flatMap((element) => {
      const found = find(element);
      return found === undefined ? [] : [[element.id, found] as const];
    }),
  );

const resourceIdsOf = <Found extends { resourceId: string }>(
  matched: ReadonlyMap<string, Found>,
): ReadonlyMap<string, string> =>
  new Map([...matched].map(([elementId, found]) => [elementId, found.resourceId]));

// セキュリティグループは、その EC2 のサブネットが属する VPC に作る
const vpcIdOfInstance = (desired: Desired, instance: Ec2Instance): string | undefined =>
  desired.subnets.find((subnet) => subnet.id === instance.subnetId)?.vpcId;

// AWS では起動したあとに入れ替えられるが、kumuzu は図のグループで起動し直して揃える
const inSecurityGroup = (
  found: ObservedInstance,
  securityGroupResourceId: string | undefined,
): boolean =>
  securityGroupResourceId !== undefined &&
  found.securityGroupResourceIds.includes(securityGroupResourceId);

// 図の要素ごとに、図のとおりの所属で今あるリソースを一つ選ぶ
const match = (desired: Desired, observed: ObservedNetwork): Matched => {
  const vpcs = resourceIdsOf(
    matchedBy(desired.vpcs, (vpc) => observed.vpcs.find((found) => found.elementId === vpc.id)),
  );
  const subnets = resourceIdsOf(
    matchedBy(desired.subnets, (subnet) =>
      observed.subnets.find(
        (found) =>
          found.elementId === subnet.id &&
          found.vpcResourceId === vpcs.get(subnet.vpcId) &&
          found.cidrBlock === subnet.cidrBlock,
      ),
    ),
  );
  const securityGroups = matchedBy(desired.instances, (instance) => {
    const vpcId = vpcIdOfInstance(desired, instance);
    const vpcResourceId = vpcId === undefined ? undefined : vpcs.get(vpcId);
    return observed.securityGroups.find(
      (found) =>
        found.elementId === instance.id &&
        vpcResourceId !== undefined &&
        found.vpcResourceId === vpcResourceId,
    );
  });
  const instances = resourceIdsOf(
    matchedBy(desired.instances, (instance) =>
      observed.instances.find(
        (found) =>
          found.elementId === instance.id &&
          found.state === "live" &&
          found.subnetResourceId === subnets.get(instance.subnetId) &&
          found.publicIp === instance.publicIp &&
          inSecurityGroup(found, securityGroups.get(instance.id)?.resourceId),
      ),
    ),
  );
  const internetGateways = matchedBy(desired.vpcs, (vpc) => {
    const vpcResourceId = vpcs.get(vpc.id);
    return observed.internetGateways.find(
      (found) =>
        vpcResourceId !== undefined &&
        found.elementId === vpc.id &&
        found.attachedVpcResourceIds.every((attached) => attached === vpcResourceId),
    );
  });
  const routeTables = matchedBy(desired.vpcs, (vpc) =>
    observed.routeTables.find(
      (found) => found.elementId === vpc.id && found.vpcResourceId === vpcs.get(vpc.id),
    ),
  );
  return { vpcs, subnets, instances, internetGateways, routeTables, securityGroups };
};

// 図にある VPC の中にあるか。図に無い VPC は、前の画面や別のタブのものかもしれないので触れない
const inManagedVpc = (observed: ObservedNetwork, matched: Matched) => {
  const managedVpcs = new Set(matched.vpcs.values());
  const managedSubnets = new Set(
    observed.subnets
      .filter((subnet) => managedVpcs.has(subnet.vpcResourceId))
      .map((subnet) => subnet.resourceId),
  );
  return (instance: ObservedInstance): boolean =>
    instance.subnetResourceId !== null && managedSubnets.has(instance.subnetResourceId);
};

// 同じ要素 ID のインスタンスは一つだけにする。所属を変えたものは、終了してから新しいサブネットで起動し直す
const terminations = (desired: Desired, observed: ObservedNetwork, matched: Matched) => {
  const kept = new Set(matched.instances.values());
  const desiredIds = new Set(desired.instances.map((instance) => instance.id));
  const managed = inManagedVpc(observed, matched);
  return observed.instances
    .filter(
      (instance) =>
        !kept.has(instance.resourceId) && (desiredIds.has(instance.elementId) || managed(instance)),
    )
    .map((instance): ApplyStep => ({
      action: "terminateInstance",
      resourceId: instance.resourceId,
      elementId: instance.elementId,
      replacing: desiredIds.has(instance.elementId),
    }));
};

// AWS は別の VPC のグループを送り元にできないので、VPC 間の接続には許可を置かず、届かないままにする
const authorizable = (desired: Desired, connection: Connection): boolean => {
  if (connection.from.kind === "internet") {
    return true;
  }
  const vpcIdOf = (instanceId: string) => {
    const instance = desired.instances.find(({ id }) => id === instanceId);
    return instance === undefined ? undefined : vpcIdOfInstance(desired, instance);
  };
  const vpcId = vpcIdOf(connection.to);
  return vpcId !== undefined && vpcIdOf(connection.from.id) === vpcId;
};

// 送り元のグループがまだ無ければ null。その許可は置かれていないので、足す側に回る
const ingressOf = (connection: Connection, matched: Matched): Ingress | null => {
  if (connection.from.kind === "internet") {
    return { source: INTERNET_SOURCE, port: connection.port };
  }
  const resourceId = matched.securityGroups.get(connection.from.id)?.resourceId;
  return resourceId === undefined
    ? null
    : { source: { kind: "securityGroup", resourceId }, port: connection.port };
};

const desiredIngressOf = (
  desired: Desired,
  matched: Matched,
  instanceId: string,
): (Ingress | null)[] =>
  desired.connections
    .filter((connection) => connection.to === instanceId && authorizable(desired, connection))
    .map((connection) => ingressOf(connection, matched));

// 消すグループの規則も取り消す。AWS Emulator は、ほかのグループから参照されているグループを消させない
const revocations = (
  desired: Desired,
  observed: ObservedNetwork,
  matched: Matched,
): ApplyStep[] => {
  const managedVpcs = new Set(matched.vpcs.values());
  return observed.securityGroups
    .filter((group) => managedVpcs.has(group.vpcResourceId))
    .flatMap((group) => {
      const kept = matched.securityGroups.get(group.elementId)?.resourceId === group.resourceId;
      const wanted = kept ? desiredIngressOf(desired, matched, group.elementId) : [];
      return extraIngress(group.ingress, wanted).map((ingress): ApplyStep => ({
        action: "revokeIngress",
        elementId: group.elementId,
        securityGroupResourceId: group.resourceId,
        ingress,
      }));
    });
};

// 使っているインスタンスを終了してから消す。AWS Emulator は使われているグループを消させない
const securityGroupDeletions = (observed: ObservedNetwork, matched: Matched): ApplyStep[] => {
  const managedVpcs = new Set(matched.vpcs.values());
  const kept = new Set([...matched.securityGroups.values()].map(({ resourceId }) => resourceId));
  return observed.securityGroups
    .filter((group) => managedVpcs.has(group.vpcResourceId) && !kept.has(group.resourceId))
    .map((group) => ({
      action: "deleteSecurityGroup",
      resourceId: group.resourceId,
      elementId: group.elementId,
    }));
};

const authorizations = (desired: Desired, matched: Matched): ApplyStep[] =>
  desired.connections
    .filter((connection) => authorizable(desired, connection))
    .flatMap((connection): ApplyStep[] => {
      const observed = matched.securityGroups.get(connection.to)?.ingress ?? [];
      return hasIngress(observed, ingressOf(connection, matched))
        ? []
        : [
            {
              action: "authorizeIngress",
              instanceId: connection.to,
              from: connection.from,
              port: connection.port,
            },
          ];
    });

const disassociations = (desired: Desired, matched: Matched): ApplyStep[] =>
  desired.subnets
    .filter((subnet) => !subnet.routesToInternet)
    .flatMap((subnet) => {
      const subnetResourceId = matched.subnets.get(subnet.id);
      const associations = matched.routeTables.get(subnet.vpcId)?.associations ?? [];
      return associations
        .filter((association) => association.subnetResourceId === subnetResourceId)
        .map(({ associationId }): ApplyStep => ({
          action: "disassociateRouteTable",
          subnetId: subnet.id,
          associationId,
        }));
    });

// 外したサブネットのアドレス範囲は次のサブネットが使うので、作るより前に消す
const subnetDeletions = (observed: ObservedNetwork, matched: Matched): ApplyStep[] => {
  const managedVpcs = new Set(matched.vpcs.values());
  const kept = new Set(matched.subnets.values());
  return observed.subnets
    .filter((subnet) => managedVpcs.has(subnet.vpcResourceId) && !kept.has(subnet.resourceId))
    .map((subnet) => ({
      action: "deleteSubnet",
      resourceId: subnet.resourceId,
      elementId: subnet.elementId,
      cidrBlock: subnet.cidrBlock,
    }));
};

const internetAccessSteps = (vpc: Vpc, matched: Matched): ApplyStep[] => {
  const vpcResourceId = matched.vpcs.get(vpc.id);
  const internetGateway = matched.internetGateways.get(vpc.id);
  const routeTable = matched.routeTables.get(vpc.id);
  const attached =
    internetGateway !== undefined &&
    vpcResourceId !== undefined &&
    internetGateway.attachedVpcResourceIds.includes(vpcResourceId);
  const routed =
    internetGateway !== undefined &&
    routeTable !== undefined &&
    routeTable.internetGatewayResourceIds.includes(internetGateway.resourceId);
  // 消えたゲートウェイへの経路が残っていると、経路を足す手順は RouteAlreadyExists で断られる
  const [previousInternetGatewayResourceId] = routeTable?.internetGatewayResourceIds ?? [];
  const routeStep: ApplyStep =
    previousInternetGatewayResourceId === undefined
      ? { action: "addInternetRoute", vpcId: vpc.id }
      : { action: "replaceInternetRoute", vpcId: vpc.id, previousInternetGatewayResourceId };
  const steps: [boolean, ApplyStep][] = [
    [internetGateway === undefined, { action: "createInternetGateway", vpcId: vpc.id }],
    [!attached, { action: "attachInternetGateway", vpcId: vpc.id }],
    [routeTable === undefined, { action: "createRouteTable", vpcId: vpc.id }],
    [!routed, routeStep],
  ];
  return steps.flatMap(([needed, step]) => (needed ? [step] : []));
};

const associations = (desired: Desired, matched: Matched): ApplyStep[] =>
  desired.subnets
    .filter((subnet) => subnet.routesToInternet)
    .filter((subnet) => {
      const subnetResourceId = matched.subnets.get(subnet.id);
      const existing = matched.routeTables.get(subnet.vpcId)?.associations ?? [];
      return !existing.some((association) => association.subnetResourceId === subnetResourceId);
    })
    .map((subnet) => ({ action: "associateRouteTable", subnetId: subnet.id, vpcId: subnet.vpcId }));

const creations = (desired: Desired, matched: Matched): ApplyStep[] => [
  ...desired.vpcs
    .filter((vpc) => !matched.vpcs.has(vpc.id))
    .map((vpc): ApplyStep => ({ action: "createVpc", vpcId: vpc.id })),
  ...desired.subnets
    .filter((subnet) => !matched.subnets.has(subnet.id))
    .map((subnet): ApplyStep => ({
      action: "createSubnet",
      subnetId: subnet.id,
      vpcId: subnet.vpcId,
      cidrBlock: subnet.cidrBlock,
    })),
  ...desired.vpcs
    .filter((vpc) =>
      desired.subnets.some((subnet) => subnet.vpcId === vpc.id && subnet.routesToInternet),
    )
    .flatMap((vpc) => internetAccessSteps(vpc, matched)),
  ...associations(desired, matched),
  ...desired.instances
    .filter((instance) => !matched.securityGroups.has(instance.id))
    .flatMap((instance): ApplyStep[] => {
      const vpcId = vpcIdOfInstance(desired, instance);
      return vpcId === undefined
        ? []
        : [{ action: "createSecurityGroup", instanceId: instance.id, vpcId }];
    }),
  ...authorizations(desired, matched),
  ...desired.instances
    .filter((instance) => !matched.instances.has(instance.id))
    .map((instance): ApplyStep => ({
      action: "runInstance",
      instanceId: instance.id,
      subnetId: instance.subnetId,
      publicIp: instance.publicIp,
    })),
];

export const planApply = (
  configuration: PrivateDatabaseConfiguration,
  observed: ObservedNetwork,
): ApplyPlan => {
  const desired: Desired = {
    vpcs: configuration.elements.filter(isVpc),
    subnets: configuration.elements.filter(isSubnet),
    instances: configuration.elements.filter(isEc2Instance),
    connections: configuration.connections,
  };
  const matched = match(desired, observed);
  return {
    existing: {
      vpc: matched.vpcs,
      subnet: matched.subnets,
      instance: matched.instances,
      internetGateway: resourceIdsOf(matched.internetGateways),
      routeTable: resourceIdsOf(matched.routeTables),
      securityGroup: resourceIdsOf(matched.securityGroups),
    },
    steps: [
      ...revocations(desired, observed, matched),
      ...terminations(desired, observed, matched),
      ...securityGroupDeletions(observed, matched),
      ...disassociations(desired, matched),
      ...subnetDeletions(observed, matched),
      ...creations(desired, matched),
    ],
  };
};
