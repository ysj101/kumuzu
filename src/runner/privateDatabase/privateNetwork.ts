import type { Ingress } from "../../domain/privateDatabase/ingress.ts";

// 「…ResourceId」は AWS が振る ID（vpc-…・subnet-… など）、「elementId」は構成の要素 ID（タグの値）
export const ELEMENT_TAG_KEY = "kumuzu-element-id";

export class NetworkModuleLoadError extends Error {}

export type ObservedVpc = { resourceId: string; elementId: string };

export type ObservedSubnet = {
  resourceId: string;
  elementId: string;
  vpcResourceId: string;
  cidrBlock: string;
};

export type ObservedInternetGateway = {
  resourceId: string;
  elementId: string;
  attachedVpcResourceIds: string[];
};

export type ObservedRouteTable = {
  resourceId: string;
  elementId: string;
  vpcResourceId: string;
  // 0.0.0.0/0 の経路の送り先
  internetGatewayResourceIds: string[];
  associations: { associationId: string; subnetResourceId: string }[];
};

// elementId は持ち主の EC2 の要素 ID。ingress は kumuzu が置ける形の許可だけ
export type ObservedSecurityGroup = {
  resourceId: string;
  elementId: string;
  vpcResourceId: string;
  ingress: Ingress[];
};

// 終了したインスタンスは含めない。shuttingDown は終了を始めたがまだ終わっていないもの
export type ObservedInstance = {
  resourceId: string;
  elementId: string;
  subnetResourceId: string | null;
  securityGroupResourceIds: string[];
  publicIp: boolean;
  state: "live" | "shuttingDown";
};

// kumuzu の要素 ID のタグを持つリソースだけ
export type ObservedNetwork = {
  vpcs: ObservedVpc[];
  subnets: ObservedSubnet[];
  internetGateways: ObservedInternetGateway[];
  routeTables: ObservedRouteTable[];
  securityGroups: ObservedSecurityGroup[];
  instances: ObservedInstance[];
};

// 読み戻しで、サブネットが使う経路表を決めるために読む。kumuzu が作らない（タグの無い）メイン経路表も含む
export type RouteTableReading = {
  resourceId: string;
  vpcResourceId: string;
  main: boolean;
  associatedSubnetResourceIds: string[];
  internetRoutes: InternetRouteReading[];
};

// 0.0.0.0/0 の経路の送り先と、エミュレーターが示す経路の状態
export type InternetRouteReading = {
  internetGatewayResourceId: string;
  state: "active" | "blackhole";
};

export const EMPTY_NETWORK: ObservedNetwork = {
  vpcs: [],
  subnets: [],
  internetGateways: [],
  routeTables: [],
  securityGroups: [],
  instances: [],
};

// パブリック IP とセキュリティグループは起動時にしか決められないので、まとめて渡す
export type InstanceLaunch = {
  elementId: string;
  subnetResourceId: string;
  securityGroupResourceId: string;
  publicIp: boolean;
};

// 作成はどれも、作るときに要素 ID のタグを付け、AWS が振った ID を返す
export type PrivateNetwork = {
  observe: () => Promise<ObservedNetwork>;
  readRouteTables: (vpcResourceIds: string[]) => Promise<RouteTableReading[]>;
  createVpc: (elementId: string, cidrBlock: string) => Promise<string>;
  createSubnet: (elementId: string, vpcResourceId: string, cidrBlock: string) => Promise<string>;
  createInternetGateway: (vpcElementId: string) => Promise<string>;
  attachInternetGateway: (
    internetGatewayResourceId: string,
    vpcResourceId: string,
  ) => Promise<void>;
  createRouteTable: (vpcElementId: string, vpcResourceId: string) => Promise<string>;
  addInternetRoute: (
    routeTableResourceId: string,
    internetGatewayResourceId: string,
  ) => Promise<void>;
  replaceInternetRoute: (
    routeTableResourceId: string,
    internetGatewayResourceId: string,
  ) => Promise<void>;
  associateRouteTable: (routeTableResourceId: string, subnetResourceId: string) => Promise<void>;
  disassociateRouteTable: (associationId: string) => Promise<void>;
  createSecurityGroup: (elementId: string, vpcResourceId: string) => Promise<string>;
  authorizeIngress: (securityGroupResourceId: string, ingress: Ingress) => Promise<void>;
  revokeIngress: (securityGroupResourceId: string, ingress: Ingress) => Promise<void>;
  deleteSecurityGroup: (securityGroupResourceId: string) => Promise<void>;
  // 終了しきるまで待つ
  terminateInstance: (instanceResourceId: string) => Promise<void>;
  deleteSubnet: (subnetResourceId: string) => Promise<void>;
  runInstance: (launch: InstanceLaunch) => Promise<string>;
};
