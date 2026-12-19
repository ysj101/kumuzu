import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { test } from "node:test";
import {
  DescribeInternetGatewaysCommand,
  DescribeVpcsCommand,
  EC2Client,
  type EC2ClientConfig,
} from "@aws-sdk/client-ec2";
import {
  connectionSourceKeyOf,
  isEc2Instance,
  isSubnet,
  type PrivateDatabaseConfiguration,
} from "../../src/domain/privateDatabase/configuration.ts";
import type {
  PrivateDatabaseReachability,
  Reachability,
  ReachabilityQuery,
  ReachabilityStage,
} from "../../src/domain/privateDatabase/reachability.ts";
import { checkEmulatorHealth } from "../../src/emulator/health.ts";
import { emulatorFiles } from "../../src/emulator/location.ts";
import { LOCAL_EMULATOR_BACKEND } from "../../src/runner/awsBackend.ts";
import { readEmulatorClientConfig } from "../../src/runner/emulatorConnection.ts";
import { reachabilityOfConfiguration } from "../../src/runner/privateDatabase/reachabilityOfConfiguration.ts";
import { createSdkPrivateNetwork } from "../../src/runner/privateDatabase/sdkPrivateNetwork.ts";
import { reportingUnreachable } from "../../src/runner/reportingUnreachable.ts";
import { byElements } from "../private_database_contract_scenario.ts";
import { FROM_INTERNET, fromInstance } from "../private_database_fixtures.ts";
import {
  CONNECTION_PORTS,
  idIssuer,
  randomConfiguration,
  randomFrom,
  type Random,
} from "../private_database_random_configuration.ts";
import { deleteVpc } from "../ec2_contract.ts";
import { analyzePath } from "./network_insights.ts";

const SEED = Number(process.env.KUMUZU_SEED ?? Date.now());
const CONFIGURATION_COUNT = 4;
const QUERIES_PER_CONFIGURATION = 8;
const ID_SUFFIX_LENGTH = 6;

// AWS Emulator の分析は、送り先のパブリック IP も、インスタンス同士の VPC の境目も見ない。
// kumuzu は AWS の決まりどおりその二つを見るので、答え合わせからは外す（docs/private-database-verification.md）
const IGNORED_BY_EMULATOR: ReachabilityStage["check"][] = ["publicIp", "sameVpc"];

const files = emulatorFiles(path.resolve(import.meta.dirname, "..", ".."));

const emulatorClientConfig = (): Promise<EC2ClientConfig> =>
  reportingUnreachable(
    {
      backend: LOCAL_EMULATOR_BACKEND,
      checkHealth: () => checkEmulatorHealth(files.caCertificatePath),
    },
    () => readEmulatorClientConfig(files),
  );

const keyOf = ({ from, to, port }: ReachabilityQuery): string =>
  `${connectionSourceKeyOf(from)} → ${to}:${port}`;

const shuffled = <Item>(random: Random, items: Item[]): Item[] =>
  items
    .map((item) => ({ item, order: random() }))
    .toSorted((left, right) => left.order - right.order)
    .map(({ item }) => item);

// 反映はその送り先に図の接続の許可しか置かないので、どの接続にも使われていないポートは必ず許可が無い
const closedPortFor = (
  configuration: PrivateDatabaseConfiguration,
  to: string,
): number | undefined =>
  CONNECTION_PORTS.find(
    (port) => !configuration.connections.some((other) => other.to === to && other.port === port),
  );

// 図に置いた接続と、同じ送り元・送り先で許可の無いポートは必ず調べる。許可の段だけが違う組を入れて、
// 許可を見ない判断が答え合わせに残らないようにする。残りは種から決まる順に選ぶ
const queriesOf = (
  configuration: PrivateDatabaseConfiguration,
  random: Random,
): ReachabilityQuery[] => {
  const servers = configuration.elements.filter(isEc2Instance);
  const others = servers.flatMap((destination) =>
    CONNECTION_PORTS.flatMap((port) => [
      { from: FROM_INTERNET, to: destination.id, port },
      ...servers
        .filter(({ id }) => id !== destination.id)
        .map((source) => ({ from: fromInstance(source.id), to: destination.id, port })),
    ]),
  );
  const candidates = [
    ...configuration.connections.map(({ from, to, port }) => ({ from, to, port })),
    ...configuration.connections.flatMap(({ from, to }) => {
      const port = closedPortFor(configuration, to);
      return port === undefined ? [] : [{ from, to, port }];
    }),
    ...shuffled(random, others),
  ];
  return candidates
    .filter(
      (query, index) => candidates.findIndex((other) => keyOf(other) === keyOf(query)) === index,
    )
    .slice(0, QUERIES_PER_CONFIGURATION);
};

const vpcElementIdOf = (
  configuration: PrivateDatabaseConfiguration,
  serverElementId: string,
): string | undefined => {
  const subnetId = configuration.elements
    .filter(isEc2Instance)
    .find(({ id }) => id === serverElementId)?.subnetId;
  return configuration.elements.filter(isSubnet).find(({ id }) => id === subnetId)?.vpcId;
};

const internetGatewayOf = async (
  client: EC2Client,
  vpcElementId: string,
): Promise<string | undefined> => {
  const { InternetGateways = [] } = await client.send(
    new DescribeInternetGatewaysCommand(byElements([vpcElementId])),
  );
  return InternetGateways[0]?.InternetGatewayId;
};

// 分析の送り元。インターネットからのときは、送り先の VPC のインターネットゲートウェイ。
// その VPC にゲートウェイが無ければ分析できないので undefined を返す
const analysisSourceOf = async (
  client: EC2Client,
  configuration: PrivateDatabaseConfiguration,
  { readBack }: PrivateDatabaseReachability,
  { from, to }: ReachabilityQuery,
): Promise<string | undefined> => {
  if (from.kind === "ec2Instance") {
    const source = readBack.servers[from.id];
    return source?.status === "located" ? source.instanceResourceId : undefined;
  }
  const vpcElementId = vpcElementIdOf(configuration, to);
  return vpcElementId === undefined ? undefined : internetGatewayOf(client, vpcElementId);
};

const expectedPathFound = (reachability: Reachability): boolean =>
  reachability.status !== "unread" &&
  reachability.stages
    .filter(({ check }) => !IGNORED_BY_EMULATOR.includes(check))
    .every(({ met }) => met);

const deleteVpcsOf = async (
  client: EC2Client,
  configuration: PrivateDatabaseConfiguration,
): Promise<void> => {
  const { Vpcs = [] } = await client.send(
    new DescribeVpcsCommand(byElements(configuration.elements.map(({ id }) => id))),
  );
  for (const { VpcId } of Vpcs) {
    if (VpcId !== undefined) await deleteVpc(client, VpcId);
  }
};

test("AWS Emulator: 届くかどうかの判断が、Reachability Analyzer の答えと一致する", async () => {
  console.log(`KUMUZU_SEED=${SEED}`);
  const network = createSdkPrivateNetwork({
    backend: LOCAL_EMULATOR_BACKEND,
    checkHealth: async () => ({ reachable: true }),
    clientConfig: emulatorClientConfig,
  });
  const client = new EC2Client(await emulatorClientConfig());
  const random = randomFrom(SEED);
  const issueId = idIssuer(randomUUID().replaceAll("-", "").slice(0, ID_SUFFIX_LENGTH));
  const generated = Array.from({ length: CONFIGURATION_COUNT }, () => {
    const configuration = randomConfiguration(random, issueId);
    return { configuration, queries: queriesOf(configuration, random) };
  });
  const compared = { count: 0 };
  try {
    for (const { configuration, queries } of generated) {
      const shown = JSON.stringify(configuration);
      try {
        const result = await reachabilityOfConfiguration(network, { configuration, queries });
        assert.ok(
          Object.values(result.readBack.applied.elements).every(
            ({ status }) => status === "available",
          ),
          `反映が終わりませんでした: ${shown} ${JSON.stringify(result.readBack.applied.steps)}`,
        );
        for (const { query, reachability } of result.verdicts) {
          assert.notEqual(
            reachability.status,
            "unread",
            `読み戻せませんでした: ${keyOf(query)} ${shown} ${JSON.stringify(reachability)}`,
          );
          const source = await analysisSourceOf(client, configuration, result, query);
          if (source === undefined) {
            assert.equal(
              reachability.status,
              "unreachable",
              `分析の送り元が無いのに届くと判断しました: ${keyOf(query)} ${shown} ${JSON.stringify(reachability)}`,
            );
            continue;
          }
          const destination = result.readBack.servers[query.to];
          assert.ok(destination?.status === "located", `${keyOf(query)} ${shown}`);
          const analysis = await analyzePath(
            client,
            source,
            destination.instanceResourceId,
            query.port,
          );
          compared.count += 1;
          assert.equal(
            analysis.found,
            expectedPathFound(reachability),
            [
              `判断と分析が食い違いました: ${keyOf(query)}`,
              `構成: ${shown}`,
              `kumuzu: ${JSON.stringify(reachability)}`,
              `分析: ${JSON.stringify(analysis)}（送り元 ${source} → ${destination.instanceResourceId}）`,
            ].join("\n"),
          );
        }
      } finally {
        await deleteVpcsOf(client, configuration);
      }
    }
    assert.ok(compared.count > 0, `答え合わせした組がありません: KUMUZU_SEED=${SEED}`);
    console.log(`答え合わせした組: ${compared.count}`);
  } finally {
    client.destroy();
  }
});
