import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  DescribeVpcsCommand,
  EC2Client,
  type EC2ClientConfig,
  type Filter,
} from "@aws-sdk/client-ec2";
import type { PrivateDatabaseApplyResult } from "../src/domain/privateDatabase/applyResult.ts";
import {
  WITHOUT_CONNECTIONS,
  type ConfigurationElement,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import {
  ELEMENT_TAG_KEY,
  type PrivateNetwork,
} from "../src/runner/privateDatabase/privateNetwork.ts";
import { createSdkPrivateNetwork } from "../src/runner/privateDatabase/sdkPrivateNetwork.ts";
import { deleteVpc } from "./ec2_contract.ts";
import {
  connectionOf,
  fromInstance,
  FROM_INTERNET,
  instanceOf,
  INTERNET,
  subnetOf,
  vpcOf,
} from "./private_database_fixtures.ts";

const UNIQUE_SUFFIX_LENGTH = 8;
export const PUBLIC_CIDR_BLOCK = "10.0.0.0/24";
export const PRIVATE_CIDR_BLOCK = "10.0.1.0/24";
export const INTERNET_CIDR_BLOCK = "0.0.0.0/0";
export const WEB_PORT = 80;
export const DATABASE_PORT = 5432;

// 試験ごとに別の要素 ID を使う。AWS Emulator には前の試験や画面のリソースが残っている
const scenario = () => {
  const suffix = randomUUID().slice(0, UNIQUE_SUFFIX_LENGTH);
  const vpc = vpcOf(`vpc${suffix}`);
  const publicSubnet = subnetOf(`pub${suffix}`, vpc.id, PUBLIC_CIDR_BLOCK, true);
  const privateSubnet = subnetOf(`priv${suffix}`, vpc.id, PRIVATE_CIDR_BLOCK);
  const web = instanceOf(`web${suffix}`, publicSubnet.id);
  const database = instanceOf(`db${suffix}`, privateSubnet.id);
  return { suffix, vpc, publicSubnet, privateSubnet, web, database };
};
export type Scenario = ReturnType<typeof scenario>;

export const configurationOf = (
  ...elements: ConfigurationElement[]
): PrivateDatabaseConfiguration => ({ elements, ...WITHOUT_CONNECTIONS });

export const fullConfiguration = (s: Scenario) =>
  configurationOf(s.vpc, s.publicSubnet, s.privateSubnet, s.web, s.database);

// インターネットから Web へ、Web からデータベースへの接続と、Web のパブリック IP を足した構成
export const connectedConfiguration = (s: Scenario): PrivateDatabaseConfiguration => ({
  elements: [s.vpc, s.publicSubnet, s.privateSubnet, { ...s.web, publicIp: true }, s.database],
  internet: INTERNET,
  connections: [
    connectionOf(`conna${s.suffix}`, FROM_INTERNET, s.web.id, WEB_PORT),
    connectionOf(`connb${s.suffix}`, fromInstance(s.web.id), s.database.id, DATABASE_PORT),
  ],
});

export const byElements = (elementIds: string[]): { Filters: Filter[] } => ({
  Filters: [{ Name: `tag:${ELEMENT_TAG_KEY}`, Values: elementIds }],
});

export const filter = (name: string, value: string): Filter => ({ Name: name, Values: [value] });

export const resourceIdIn = (result: PrivateDatabaseApplyResult, elementId: string): string => {
  const state = result.elements[elementId];
  assert.ok(state?.status === "available", `${elementId}: ${JSON.stringify(state)}`);
  return state.resourceId;
};

const vpcResourceIdOf = async (client: EC2Client, vpcElementId: string) => {
  const { Vpcs = [] } = await client.send(new DescribeVpcsCommand(byElements([vpcElementId])));
  return Vpcs.flatMap(({ VpcId }) => (VpcId === undefined ? [] : [VpcId]));
};

// 試験ごとに SDK の実行部と答え合わせ用のクライアントを開き、終わったら試験の VPC を中身ごと消す
export const contractTest = (
  implementation: string,
  clientConfig: () => Promise<EC2ClientConfig>,
  name: string,
  body: (network: PrivateNetwork, client: EC2Client, s: Scenario) => Promise<void>,
): void => {
  test(`${implementation}: ${name}`, async () => {
    const network = createSdkPrivateNetwork({
      backend: LOCAL_EMULATOR_BACKEND,
      checkHealth: async () => ({ reachable: true }),
      clientConfig,
    });
    const client = new EC2Client(await clientConfig());
    const s = scenario();
    try {
      await body(network, client, s);
    } finally {
      await Promise.all(
        (await vpcResourceIdOf(client, s.vpc.id)).map((vpcId) => deleteVpc(client, vpcId)),
      );
      client.destroy();
    }
  });
};
