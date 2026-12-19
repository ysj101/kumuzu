import type { Ingress } from "../src/domain/privateDatabase/ingress.ts";
import { extraIngress, hasIngress } from "../src/runner/privateDatabase/ingress.ts";
import type {
  InstanceLaunch,
  InternetRouteReading,
  ObservedInternetGateway,
  ObservedNetwork,
  ObservedRouteTable,
  ObservedSecurityGroup,
  ObservedSubnet,
  ObservedVpc,
  PrivateNetwork,
  RouteTableReading,
} from "../src/runner/privateDatabase/privateNetwork.ts";

type MemoryInstance = {
  resourceId: string;
  elementId: string;
  subnetResourceId: string;
  vpcResourceId: string;
  securityGroupResourceIds: string[];
  publicIp: boolean;
  terminated: boolean;
};

export type MemoryNetworkState = {
  vpcs: ObservedVpc[];
  subnets: ObservedSubnet[];
  internetGateways: ObservedInternetGateway[];
  routeTables: ObservedRouteTable[];
  securityGroups: ObservedSecurityGroup[];
  instances: MemoryInstance[];
};

// atCall 回目（0 から数える）の変更の依頼で止める。before は何もせずに、after は変更してから応答を失う
export type Interruption = { atCall: number; when: "before" | "after" };

export type MemoryPrivateNetwork = PrivateNetwork & {
  state: () => MemoryNetworkState;
  // 今の状態を写した別のネットワーク。止める位置だけを変えて同じ状態から試すため
  copy: (interruption?: Interruption) => MemoryPrivateNetwork;
  stopInterrupting: () => void;
};

const awsError = (name: string, message: string): Error =>
  Object.assign(new Error(message), { name });

const EMPTY_STATE: MemoryNetworkState = {
  vpcs: [],
  subnets: [],
  internetGateways: [],
  routeTables: [],
  securityGroups: [],
  instances: [],
};

const copied = (state: MemoryNetworkState): MemoryNetworkState => structuredClone(state);

const found = <Item extends { resourceId: string }>(
  items: Item[],
  resourceId: string,
  errorName: string,
): Item => {
  const item = items.find((candidate) => candidate.resourceId === resourceId);
  if (item === undefined) {
    throw awsError(errorName, `${resourceId} がありません`);
  }
  return item;
};

const observedOf = (state: MemoryNetworkState): ObservedNetwork => ({
  ...copied(state),
  instances: state.instances
    .filter((instance) => !instance.terminated)
    .map(({ resourceId, elementId, subnetResourceId, securityGroupResourceIds, publicIp }) => ({
      resourceId,
      elementId,
      subnetResourceId,
      securityGroupResourceIds,
      publicIp,
      state: "live",
    })),
});

// AWS は VPC ごとにメイン経路表を作る。メモリ内では状態に持たず、VPC の ID から決まる ID で返す
export const mainRouteTableIdOf = (vpcResourceId: string): string => `rtb-main-${vpcResourceId}`;

const routeTablesOf = (
  state: MemoryNetworkState,
  vpcResourceIds: string[],
): RouteTableReading[] => [
  ...state.vpcs
    .filter(({ resourceId }) => vpcResourceIds.includes(resourceId))
    .map(({ resourceId }) => ({
      resourceId: mainRouteTableIdOf(resourceId),
      vpcResourceId: resourceId,
      main: true,
      associatedSubnetResourceIds: [],
      internetRoutes: [],
    })),
  ...state.routeTables
    .filter(({ vpcResourceId }) => vpcResourceIds.includes(vpcResourceId))
    .map(({ resourceId, vpcResourceId, associations, internetGatewayResourceIds }) => ({
      resourceId,
      vpcResourceId,
      main: false,
      associatedSubnetResourceIds: associations.map(({ subnetResourceId }) => subnetResourceId),
      internetRoutes: internetGatewayResourceIds.map(
        (internetGatewayResourceId): InternetRouteReading => ({
          internetGatewayResourceId,
          state: "active",
        }),
      ),
    })),
];

// AWS Emulator の厳しい方に合わせる。終了していないインスタンスのあるサブネットは消せない
const operationsOn = (state: MemoryNetworkState, issueId: (prefix: string) => string) => ({
  createVpc: async (elementId: string) => {
    const resourceId = issueId("vpc");
    state.vpcs.push({ resourceId, elementId });
    return resourceId;
  },
  createSubnet: async (elementId: string, vpcResourceId: string, cidrBlock: string) => {
    found(state.vpcs, vpcResourceId, "InvalidVpcID.NotFound");
    if (state.subnets.some((s) => s.vpcResourceId === vpcResourceId && s.cidrBlock === cidrBlock)) {
      throw awsError("InvalidSubnet.Conflict", `${cidrBlock} は使われています`);
    }
    const resourceId = issueId("subnet");
    state.subnets.push({ resourceId, elementId, vpcResourceId, cidrBlock });
    return resourceId;
  },
  createInternetGateway: async (vpcElementId: string) => {
    const resourceId = issueId("igw");
    state.internetGateways.push({
      resourceId,
      elementId: vpcElementId,
      attachedVpcResourceIds: [],
    });
    return resourceId;
  },
  attachInternetGateway: async (internetGatewayResourceId: string, vpcResourceId: string) => {
    const gateway = found(state.internetGateways, internetGatewayResourceId, "InvalidGateway");
    found(state.vpcs, vpcResourceId, "InvalidVpcID.NotFound");
    if (gateway.attachedVpcResourceIds.length > 0) {
      throw awsError("Resource.AlreadyAssociated", `${internetGatewayResourceId} は付いています`);
    }
    gateway.attachedVpcResourceIds.push(vpcResourceId);
  },
  createRouteTable: async (vpcElementId: string, vpcResourceId: string) => {
    found(state.vpcs, vpcResourceId, "InvalidVpcID.NotFound");
    const resourceId = issueId("rtb");
    state.routeTables.push({
      resourceId,
      elementId: vpcElementId,
      vpcResourceId,
      internetGatewayResourceIds: [],
      associations: [],
    });
    return resourceId;
  },
  addInternetRoute: async (routeTableResourceId: string, internetGatewayResourceId: string) => {
    const routeTable = found(state.routeTables, routeTableResourceId, "InvalidRouteTableID");
    const gateway = found(state.internetGateways, internetGatewayResourceId, "InvalidGateway");
    if (!gateway.attachedVpcResourceIds.includes(routeTable.vpcResourceId)) {
      throw awsError("InvalidParameterValue", "経路表とゲートウェイの VPC が違います");
    }
    if (routeTable.internetGatewayResourceIds.length > 0) {
      throw awsError("RouteAlreadyExists", "0.0.0.0/0 の経路があります");
    }
    routeTable.internetGatewayResourceIds.push(internetGatewayResourceId);
  },
  replaceInternetRoute: async (routeTableResourceId: string, internetGatewayResourceId: string) => {
    const routeTable = found(state.routeTables, routeTableResourceId, "InvalidRouteTableID");
    const gateway = found(state.internetGateways, internetGatewayResourceId, "InvalidGateway");
    if (!gateway.attachedVpcResourceIds.includes(routeTable.vpcResourceId)) {
      throw awsError("InvalidParameterValue", "経路表とゲートウェイの VPC が違います");
    }
    if (routeTable.internetGatewayResourceIds.length === 0) {
      throw awsError("InvalidRoute.NotFound", "0.0.0.0/0 の経路がありません");
    }
    routeTable.internetGatewayResourceIds.splice(
      0,
      routeTable.internetGatewayResourceIds.length,
      internetGatewayResourceId,
    );
  },
  associateRouteTable: async (routeTableResourceId: string, subnetResourceId: string) => {
    const routeTable = found(state.routeTables, routeTableResourceId, "InvalidRouteTableID");
    const subnet = found(state.subnets, subnetResourceId, "InvalidSubnetID.NotFound");
    if (subnet.vpcResourceId !== routeTable.vpcResourceId) {
      throw awsError("InvalidParameterValue", "経路表とサブネットの VPC が違います");
    }
    const associated = state.routeTables.some(({ associations }) =>
      associations.some((association) => association.subnetResourceId === subnetResourceId),
    );
    if (associated) {
      throw awsError("Resource.AlreadyAssociated", `${subnetResourceId} は関連付いています`);
    }
    routeTable.associations.push({ associationId: issueId("rtbassoc"), subnetResourceId });
  },
  disassociateRouteTable: async (associationId: string) => {
    const routeTable = state.routeTables.find(({ associations }) =>
      associations.some((association) => association.associationId === associationId),
    );
    if (routeTable === undefined) {
      throw awsError("InvalidAssociationID.NotFound", `${associationId} がありません`);
    }
    routeTable.associations = routeTable.associations.filter(
      (association) => association.associationId !== associationId,
    );
  },
  createSecurityGroup: async (elementId: string, vpcResourceId: string) => {
    found(state.vpcs, vpcResourceId, "InvalidVpcID.NotFound");
    const named = state.securityGroups.some(
      (group) => group.vpcResourceId === vpcResourceId && group.elementId === elementId,
    );
    if (named) {
      throw awsError("InvalidGroup.Duplicate", `${elementId} のグループは VPC にあります`);
    }
    const resourceId = issueId("sg");
    state.securityGroups.push({ resourceId, elementId, vpcResourceId, ingress: [] });
    return resourceId;
  },
  authorizeIngress: async (securityGroupResourceId: string, ingress: Ingress) => {
    const group = found(state.securityGroups, securityGroupResourceId, "InvalidGroup.NotFound");
    if (ingress.source.kind === "securityGroup") {
      const source = found(
        state.securityGroups,
        ingress.source.resourceId,
        "InvalidGroup.NotFound",
      );
      if (source.vpcResourceId !== group.vpcResourceId) {
        throw awsError("InvalidGroup.NotFound", "別の VPC のグループは送り元にできません");
      }
    }
    if (hasIngress(group.ingress, ingress)) {
      throw awsError("InvalidPermission.Duplicate", "同じ規則があります");
    }
    group.ingress.push(ingress);
  },
  revokeIngress: async (securityGroupResourceId: string, ingress: Ingress) => {
    const group = found(state.securityGroups, securityGroupResourceId, "InvalidGroup.NotFound");
    if (!hasIngress(group.ingress, ingress)) {
      throw awsError("InvalidPermission.NotFound", "その規則はありません");
    }
    // 取り消す許可を除いた残り
    group.ingress = extraIngress(group.ingress, [ingress]);
  },
  deleteSecurityGroup: async (securityGroupResourceId: string) => {
    found(state.securityGroups, securityGroupResourceId, "InvalidGroup.NotFound");
    const referenced = state.securityGroups.some(({ ingress }) =>
      ingress.some(
        ({ source }) =>
          source.kind === "securityGroup" && source.resourceId === securityGroupResourceId,
      ),
    );
    const used = state.instances.some(
      (instance) =>
        !instance.terminated && instance.securityGroupResourceIds.includes(securityGroupResourceId),
    );
    if (referenced || used) {
      throw awsError("DependencyViolation", `${securityGroupResourceId} は使われています`);
    }
    state.securityGroups = state.securityGroups.filter(
      (group) => group.resourceId !== securityGroupResourceId,
    );
  },
  terminateInstance: async (instanceResourceId: string) => {
    found(state.instances, instanceResourceId, "InvalidInstanceID.NotFound").terminated = true;
  },
  deleteSubnet: async (subnetResourceId: string) => {
    found(state.subnets, subnetResourceId, "InvalidSubnetID.NotFound");
    const inUse = state.instances.some(
      (instance) => !instance.terminated && instance.subnetResourceId === subnetResourceId,
    );
    if (inUse) {
      throw awsError(
        "DependencyViolation",
        `${subnetResourceId} に終了していないインスタンスがあります`,
      );
    }
    state.subnets = state.subnets.filter((subnet) => subnet.resourceId !== subnetResourceId);
    state.routeTables.forEach((routeTable) => {
      routeTable.associations = routeTable.associations.filter(
        (association) => association.subnetResourceId !== subnetResourceId,
      );
    });
  },
  runInstance: async ({
    elementId,
    subnetResourceId,
    securityGroupResourceId,
    publicIp,
  }: InstanceLaunch) => {
    const subnet = found(state.subnets, subnetResourceId, "InvalidSubnetID.NotFound");
    const group = found(state.securityGroups, securityGroupResourceId, "InvalidGroup.NotFound");
    if (group.vpcResourceId !== subnet.vpcResourceId) {
      throw awsError("InvalidParameterValue", "グループとサブネットの VPC が違います");
    }
    const resourceId = issueId("i");
    state.instances.push({
      resourceId,
      elementId,
      subnetResourceId,
      vpcResourceId: subnet.vpcResourceId,
      securityGroupResourceIds: [securityGroupResourceId],
      publicIp,
      terminated: false,
    });
    return resourceId;
  },
});

export const createMemoryPrivateNetwork = (
  interruption: Interruption | null = null,
  initial: MemoryNetworkState = EMPTY_STATE,
  firstId = 1,
): MemoryPrivateNetwork => {
  const state = copied(initial);
  const counters = { nextId: firstId, calls: 0, interruption };
  const issueId = (prefix: string) => `${prefix}-${String(counters.nextId++).padStart(4, "0")}`;
  const operations = operationsOn(state, issueId);
  const changing = async <Result>(name: string, change: () => Promise<Result>): Promise<Result> => {
    const call = counters.calls++;
    const stopping = counters.interruption?.atCall === call ? counters.interruption : null;
    if (stopping?.when === "before") {
      throw awsError("RequestTimeout", `${name} の前で止めました`);
    }
    const result = await change();
    if (stopping?.when === "after") {
      throw awsError("RequestTimeout", `${name} のあとで応答を失いました`);
    }
    return result;
  };
  return {
    observe: async () => observedOf(state),
    readRouteTables: async (vpcResourceIds) => routeTablesOf(state, vpcResourceIds),
    createVpc: (elementId) => changing("createVpc", () => operations.createVpc(elementId)),
    createSubnet: (elementId, vpcResourceId, cidrBlock) =>
      changing("createSubnet", () => operations.createSubnet(elementId, vpcResourceId, cidrBlock)),
    createInternetGateway: (vpcElementId) =>
      changing("createInternetGateway", () => operations.createInternetGateway(vpcElementId)),
    attachInternetGateway: (internetGatewayResourceId, vpcResourceId) =>
      changing("attachInternetGateway", () =>
        operations.attachInternetGateway(internetGatewayResourceId, vpcResourceId),
      ),
    createRouteTable: (vpcElementId, vpcResourceId) =>
      changing("createRouteTable", () => operations.createRouteTable(vpcElementId, vpcResourceId)),
    addInternetRoute: (routeTableResourceId, internetGatewayResourceId) =>
      changing("addInternetRoute", () =>
        operations.addInternetRoute(routeTableResourceId, internetGatewayResourceId),
      ),
    replaceInternetRoute: (routeTableResourceId, internetGatewayResourceId) =>
      changing("replaceInternetRoute", () =>
        operations.replaceInternetRoute(routeTableResourceId, internetGatewayResourceId),
      ),
    associateRouteTable: (routeTableResourceId, subnetResourceId) =>
      changing("associateRouteTable", () =>
        operations.associateRouteTable(routeTableResourceId, subnetResourceId),
      ),
    disassociateRouteTable: (associationId) =>
      changing("disassociateRouteTable", () => operations.disassociateRouteTable(associationId)),
    terminateInstance: (instanceResourceId) =>
      changing("terminateInstance", () => operations.terminateInstance(instanceResourceId)),
    deleteSubnet: (subnetResourceId) =>
      changing("deleteSubnet", () => operations.deleteSubnet(subnetResourceId)),
    createSecurityGroup: (elementId, vpcResourceId) =>
      changing("createSecurityGroup", () =>
        operations.createSecurityGroup(elementId, vpcResourceId),
      ),
    authorizeIngress: (securityGroupResourceId, ingress) =>
      changing("authorizeIngress", () =>
        operations.authorizeIngress(securityGroupResourceId, ingress),
      ),
    revokeIngress: (securityGroupResourceId, ingress) =>
      changing("revokeIngress", () => operations.revokeIngress(securityGroupResourceId, ingress)),
    deleteSecurityGroup: (securityGroupResourceId) =>
      changing("deleteSecurityGroup", () =>
        operations.deleteSecurityGroup(securityGroupResourceId),
      ),
    runInstance: (launch) => changing("runInstance", () => operations.runInstance(launch)),
    state: () => copied(state),
    copy: (next) => createMemoryPrivateNetwork(next ?? null, state, counters.nextId),
    stopInterrupting: () => {
      counters.interruption = null;
    },
  };
};
