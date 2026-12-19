import {
  connectionSourceKeyOf,
  isEc2Instance,
  type ConfigurationElement,
  type Connection,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { nextSubnetCidrBlock } from "../src/domain/privateDatabase/subnetCidrBlock.ts";
import {
  connectionOf,
  fromInstance,
  FROM_INTERNET,
  instanceOf,
  INTERNET,
  subnetOf,
  vpcOf,
} from "./private_database_fixtures.ts";

const MAX_VPCS = 2;
const MAX_SUBNETS_PER_VPC = 3;
const MAX_INSTANCES_PER_SUBNET = 2;
const UINT32_RANGE = 2 ** 32;
const INTERNET_CHANCE = 0.5;
const PUBLIC_IP_CHANCE = 0.5;
const MAX_CONNECTIONS = 3;
export const CONNECTION_PORTS = [80, 443, 5432];

export type Random = () => number;

// 再現できるように、種から決まる乱数を使う（mulberry32）
export const randomFrom = (seed: number): Random => {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (state.value + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const scrambled = mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed));
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / UINT32_RANGE;
  };
};

export const upTo = (random: Random, max: number): number => Math.floor(random() * (max + 1));
export const pick = <Item>(random: Random, items: Item[]): Item | undefined =>
  items[Math.floor(random() * items.length)];

// suffix は、実行環境に残るリソースの要素 ID を試験ごとに分けるために挟む
export const idIssuer = (suffix = "") => {
  const counter = { next: 0 };
  return (prefix: string) => `${prefix}${suffix}${String(counter.next++).padStart(4, "0")}`;
};
export type IssueId = ReturnType<typeof idIssuer>;

export type Elements = ConfigurationElement[];

export const withSubnet = (
  elements: Elements,
  vpcId: string,
  id: string,
  random: Random,
): Elements => {
  const assignment = nextSubnetCidrBlock({ elements }, vpcId);
  return assignment.assigned
    ? [...elements, subnetOf(id, vpcId, assignment.cidrBlock, random() < INTERNET_CHANCE)]
    : elements;
};

export const withVpc = (elements: Elements, random: Random, issueId: IssueId): Elements => {
  const vpc = vpcOf(issueId("vpc"));
  const subnetIds = Array.from({ length: upTo(random, MAX_SUBNETS_PER_VPC) }, () => issueId("sub"));
  const withSubnets = subnetIds.reduce(
    (current, id) => withSubnet(current, vpc.id, id, random),
    [...elements, vpc],
  );
  return subnetIds.reduce(
    (current, subnetId) => [
      ...current,
      ...Array.from({ length: upTo(random, MAX_INSTANCES_PER_SUBNET) }, () =>
        instanceOf(issueId("ec2"), subnetId, random() < PUBLIC_IP_CHANCE),
      ),
    ],
    withSubnets,
  );
};

const routeKeyOf = ({ from, to, port }: Connection): string =>
  `${connectionSourceKeyOf(from)} → ${to}:${port}`;

// 送り元か送り先を外した接続と、同じ経路の重複は、構成の検査が断るので取り除く
export const liveConnections = (elements: Elements, connections: Connection[]): Connection[] => {
  const instanceIds = new Set(elements.filter(isEc2Instance).map(({ id }) => id));
  return connections
    .filter(
      ({ from, to }) =>
        instanceIds.has(to) && (from.kind === "internet" || instanceIds.has(from.id)),
    )
    .filter(
      (connection, index, kept) =>
        kept.findIndex((other) => routeKeyOf(other) === routeKeyOf(connection)) === index,
    );
};

// 送り元はインターネットか、送り先と違う EC2
export const connectionTo = (
  elements: Elements,
  random: Random,
  issueId: IssueId,
): Connection[] => {
  const instances = elements.filter(isEc2Instance);
  const to = pick(random, instances);
  const from = pick(
    random,
    instances.filter(({ id }) => id !== to?.id),
  );
  const port = pick(random, CONNECTION_PORTS);
  if (to === undefined || port === undefined) return [];
  const source =
    from === undefined || random() < INTERNET_CHANCE ? FROM_INTERNET : fromInstance(from.id);
  return [connectionOf(issueId("conn"), source, to.id, port)];
};

// インターネットの印はいつも置く。接続を持たない構成でも、置けることは構成の検査が認めている
export const randomConfiguration = (
  random: Random,
  issueId: IssueId,
): PrivateDatabaseConfiguration => {
  const elements = Array.from({ length: 1 + upTo(random, MAX_VPCS - 1) }).reduce<Elements>(
    (current) => withVpc(current, random, issueId),
    [],
  );
  const connections = Array.from({ length: upTo(random, MAX_CONNECTIONS) }).reduce<Connection[]>(
    (current) =>
      liveConnections(elements, [...current, ...connectionTo(elements, random, issueId)]),
    [],
  );
  return { elements, internet: INTERNET, connections };
};
