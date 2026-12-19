import {
  isEc2Instance,
  isSubnet,
  isVpc,
  type Ec2Instance,
  type PrivateDatabaseConfiguration,
  type Subnet,
  type Vpc,
} from "../../domain/privateDatabase/configuration.ts";
import type {
  ObservedInstance,
  ObservedInternetGateway,
  ObservedNetwork,
  ObservedRouteTable,
} from "./privateNetwork.ts";

export type ResourceKind = "vpc" | "subnet" | "instance" | "internetGateway" | "routeTable";

// 要素 ID から AWS のリソース ID を引く。internetGateway と routeTable のキーは、それを持つ VPC の要素 ID
export type ResourceIds = Record<ResourceKind, ReadonlyMap<string, string>>;

// vpcId・subnetId・instanceId は構成の要素 ID。図に無いリソースを片付ける手順だけが AWS の ID を持つ
export type ApplyStep =
  | { action: "terminateInstance"; resourceId: string; elementId: string; replacing: boolean }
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
  | { action: "runInstance"; instanceId: string; subnetId: string };

// existing は今あって図のとおりのもの。steps を順に実行すると、図にあるものが残りも含めて揃う
export type ApplyPlan = { existing: ResourceIds; steps: ApplyStep[] };

type Desired = { vpcs: Vpc[]; subnets: Subnet[]; instances: Ec2Instance[] };

type Matched = {
  vpcs: ReadonlyMap<string, string>;
  subnets: ReadonlyMap<string, string>;
  instances: ReadonlyMap<string, string>;
  internetGateways: ReadonlyMap<string, ObservedInternetGateway>;
  routeTables: ReadonlyMap<string, ObservedRouteTable>;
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
  const instances = resourceIdsOf(
    matchedBy(desired.instances, (instance) =>
      observed.instances.find(
        (found) =>
          found.elementId === instance.id &&
          found.state === "live" &&
          found.subnetResourceId === subnets.get(instance.subnetId),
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
  return { vpcs, subnets, instances, internetGateways, routeTables };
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
    .filter((instance) => !matched.instances.has(instance.id))
    .map((instance): ApplyStep => ({
      action: "runInstance",
      instanceId: instance.id,
      subnetId: instance.subnetId,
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
  };
  const matched = match(desired, observed);
  return {
    existing: {
      vpc: matched.vpcs,
      subnet: matched.subnets,
      instance: matched.instances,
      internetGateway: resourceIdsOf(matched.internetGateways),
      routeTable: resourceIdsOf(matched.routeTables),
    },
    steps: [
      ...terminations(desired, observed, matched),
      ...disassociations(desired, matched),
      ...subnetDeletions(observed, matched),
      ...creations(desired, matched),
    ],
  };
};
