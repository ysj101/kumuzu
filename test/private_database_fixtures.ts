import {
  WITHOUT_CONNECTIONS,
  type Connection,
  type ConnectionSource,
  type Ec2Instance,
  type Internet,
  type PrivateDatabaseConfiguration,
  type Subnet,
  type Vpc,
} from "../src/domain/privateDatabase/configuration.ts";

const REGION_BOUNDS = { x: 0, y: 0, width: 480, height: 320 };

export const vpcOf = (id: string): Vpc => ({ kind: "vpc", id, label: id, bounds: REGION_BOUNDS });

export const subnetOf = (
  id: string,
  vpcId: string,
  cidrBlock: string,
  routesToInternet = false,
): Subnet => ({
  kind: "subnet",
  id,
  label: id,
  bounds: REGION_BOUNDS,
  vpcId,
  cidrBlock,
  routesToInternet,
});

export const instanceOf = (id: string, subnetId: string, publicIp = false): Ec2Instance => ({
  kind: "ec2Instance",
  id,
  label: id,
  position: { x: 0, y: 0 },
  subnetId,
  publicIp,
});

export const MAIN_VPC = vpcOf("vpc00001");
export const PUBLIC_SUBNET = subnetOf("public01", MAIN_VPC.id, "10.0.0.0/24", true);
export const PRIVATE_SUBNET = subnetOf("private01", MAIN_VPC.id, "10.0.1.0/24");
export const WEB_SERVER = instanceOf("web00001", PUBLIC_SUBNET.id);
export const DATABASE_SERVER = instanceOf("database01", PRIVATE_SUBNET.id);

export const PRIVATE_DATABASE_CONFIGURATION: PrivateDatabaseConfiguration = {
  ...WITHOUT_CONNECTIONS,
  elements: [MAIN_VPC, PUBLIC_SUBNET, PRIVATE_SUBNET, WEB_SERVER, DATABASE_SERVER],
};

export const INTERNET: Internet = { position: { x: 0, y: 0 } };
export const FROM_INTERNET: ConnectionSource = { kind: "internet" };

export const fromInstance = (id: string): ConnectionSource => ({ kind: "ec2Instance", id });

export const connectionOf = (
  id: string,
  from: ConnectionSource,
  to: string,
  port: number,
): Connection => ({ id, from, to, port });
