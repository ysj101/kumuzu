import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRIVATE_DATABASE_API_BASE,
  privateDatabaseApplyResultSchema,
  type PrivateDatabaseApplyResult,
} from "../src/domain/privateDatabase/applyResult.ts";
import {
  connectionSourceKeyOf,
  privateDatabaseConfigurationSchema,
  WITHOUT_CONNECTIONS,
  isEc2Instance,
  isSubnet,
  isVpc,
  type ConfigurationElement,
  type Connection,
  type PrivateDatabaseConfiguration,
} from "../src/domain/privateDatabase/configuration.ts";
import { nextSubnetCidrBlock } from "../src/domain/privateDatabase/subnetCidrBlock.ts";
import { createRunnerApp } from "../src/runner/app.ts";
import { LOCAL_EMULATOR_BACKEND } from "../src/runner/awsBackend.ts";
import { applyConfiguration } from "../src/runner/privateDatabase/applyConfiguration.ts";
import { INTERNET_SOURCE, type Ingress } from "../src/runner/privateDatabase/ingress.ts";
import { planApply } from "../src/runner/privateDatabase/planApply.ts";
import {
  createMemoryPrivateNetwork,
  type Interruption,
  type MemoryNetworkState,
  type MemoryPrivateNetwork,
} from "./memory_private_network.ts";
import { createMemoryGateway } from "./memory_gateway.ts";
import {
  connectionOf,
  DATABASE_SERVER,
  fromInstance,
  FROM_INTERNET,
  instanceOf,
  INTERNET,
  MAIN_VPC,
  PRIVATE_DATABASE_CONFIGURATION,
  PRIVATE_SUBNET,
  PUBLIC_SUBNET,
  subnetOf,
  vpcOf,
  WEB_SERVER,
} from "./private_database_fixtures.ts";
import { worldBossDependencies } from "./world_boss_run_harness.ts";

const SEED = Number(process.env.KUMUZU_SEED ?? Date.now());
const CONFIGURATION_COUNT = 24;
const EDITS_PER_CONFIGURATION = 6;
const MAX_VPCS = 2;
const MAX_SUBNETS_PER_VPC = 3;
const MAX_INSTANCES_PER_SUBNET = 2;
const UINT32_RANGE = 2 ** 32;
const STOP_MODES: Interruption["when"][] = ["before", "after"];
const INTERNET_CHANCE = 0.5;
const PUBLIC_IP_CHANCE = 0.5;
const MAX_CONNECTIONS = 3;
const CONNECTION_PORTS = [80, 443, 5432];

type Random = () => number;

// 再現できるように、種から決まる乱数を使う（mulberry32）
const randomFrom = (seed: number): Random => {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (state.value + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const scrambled = mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed));
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / UINT32_RANGE;
  };
};

const upTo = (random: Random, max: number): number => Math.floor(random() * (max + 1));
const pick = <Item>(random: Random, items: Item[]): Item | undefined =>
  items[Math.floor(random() * items.length)];

const idIssuer = () => {
  const counter = { next: 0 };
  return (prefix: string) => `${prefix}${String(counter.next++).padStart(4, "0")}`;
};
type IssueId = ReturnType<typeof idIssuer>;

type Elements = ConfigurationElement[];

const withSubnet = (elements: Elements, vpcId: string, id: string, random: Random): Elements => {
  const assignment = nextSubnetCidrBlock({ elements }, vpcId);
  return assignment.assigned
    ? [...elements, subnetOf(id, vpcId, assignment.cidrBlock, random() < INTERNET_CHANCE)]
    : elements;
};

const withVpc = (elements: Elements, random: Random, issueId: IssueId): Elements => {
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

const removing = (elements: Elements, id: string): Elements => {
  const removed = new Set([id]);
  elements.forEach((element) => {
    const parent = element.kind === "subnet" ? element.vpcId : null;
    if (parent !== null && removed.has(parent)) removed.add(element.id);
  });
  elements.forEach((element) => {
    if (element.kind === "ec2Instance" && removed.has(element.subnetId)) removed.add(element.id);
  });
  return elements.filter((element) => !removed.has(element.id));
};

const routeKeyOf = ({ from, to, port }: Connection): string =>
  `${connectionSourceKeyOf(from)} → ${to}:${port}`;

// 送り元か送り先を外した接続と、同じ経路の重複は、構成の検査が断るので取り除く
const liveConnections = (elements: Elements, connections: Connection[]): Connection[] => {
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
const connectionTo = (elements: Elements, random: Random, issueId: IssueId): Connection[] => {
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

type Edit = (
  configuration: PrivateDatabaseConfiguration,
  random: Random,
  issueId: IssueId,
) => PrivateDatabaseConfiguration;

const editingElements =
  (change: (elements: Elements, random: Random, issueId: IssueId) => Elements): Edit =>
  (configuration, random, issueId) => {
    const elements = change(configuration.elements, random, issueId);
    return {
      ...configuration,
      elements,
      connections: liveConnections(elements, configuration.connections),
    };
  };

// 画面でできる変更。外したサブネットの範囲は、次に足すサブネットが使う
const ELEMENT_EDITS: ((elements: Elements, random: Random, issueId: IssueId) => Elements)[] = [
  (elements, random) => {
    const subnet = pick(random, elements.filter(isSubnet));
    return elements.map((element) =>
      element.kind === "subnet" && element.id === subnet?.id
        ? { ...element, routesToInternet: !element.routesToInternet }
        : element,
    );
  },
  (elements, random) => {
    const instance = pick(random, elements.filter(isEc2Instance));
    const target = pick(random, elements.filter(isSubnet));
    return elements.map((element) =>
      element.kind === "ec2Instance" && element.id === instance?.id && target !== undefined
        ? { ...element, subnetId: target.id }
        : element,
    );
  },
  (elements, random) => {
    const subnet = pick(random, elements.filter(isSubnet));
    return subnet === undefined ? elements : removing(elements, subnet.id);
  },
  (elements, random, issueId) => {
    const vpc = pick(random, elements.filter(isVpc));
    return vpc === undefined ? elements : withSubnet(elements, vpc.id, issueId("sub"), random);
  },
  (elements, random, issueId) => {
    const subnet = pick(random, elements.filter(isSubnet));
    return subnet === undefined ? elements : [...elements, instanceOf(issueId("ec2"), subnet.id)];
  },
  (elements, random) => {
    const instance = pick(random, elements.filter(isEc2Instance));
    return instance === undefined ? elements : removing(elements, instance.id);
  },
  (elements, random) => {
    const vpc = pick(random, elements.filter(isVpc));
    return vpc === undefined ? elements : removing(elements, vpc.id);
  },
  (elements, random, issueId) => withVpc(elements, random, issueId),
  (elements, random) => {
    const instance = pick(random, elements.filter(isEc2Instance));
    return elements.map((element) =>
      element.kind === "ec2Instance" && element.id === instance?.id
        ? { ...element, publicIp: !element.publicIp }
        : element,
    );
  },
];

const EDITS: Edit[] = [
  ...ELEMENT_EDITS.map(editingElements),
  (configuration, random, issueId) => ({
    ...configuration,
    connections: liveConnections(configuration.elements, [
      ...configuration.connections,
      ...connectionTo(configuration.elements, random, issueId),
    ]),
  }),
  (configuration, random) => {
    const dropped = pick(random, configuration.connections);
    return {
      ...configuration,
      connections: configuration.connections.filter(({ id }) => id !== dropped?.id),
    };
  },
];

// インターネットの印はいつも置く。接続を持たない構成でも、置けることは構成の検査が認めている
const randomConfiguration = (random: Random, issueId: IssueId): PrivateDatabaseConfiguration => {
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

const ingressKeyOf = ({ source, port }: Ingress): string =>
  `${source.kind === "internet" ? source.kind : source.resourceId}:${port}`;

const countBy = <Item>(items: Item[], keyOf: (item: Item) => string): Map<string, number> =>
  items.reduce(
    (counts, item) => counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1),
    new Map<string, number>(),
  );

// 同じ要素 ID のタグで二つ作っていない。動いているインスタンスも一つまで
const assertNoDuplicates = (state: MemoryNetworkState, context: string): void => {
  const groups = [
    state.vpcs,
    state.subnets,
    state.internetGateways,
    state.routeTables,
    state.securityGroups,
    state.instances.filter((instance) => !instance.terminated),
  ];
  groups.forEach((resources) => {
    countBy(resources, ({ elementId }) => elementId).forEach((count, elementId) => {
      assert.equal(count, 1, `${context}: ${elementId} のリソースが ${count} 個あります`);
    });
  });
};

const onlyOne = <Item>(items: Item[], context: string): Item => {
  assert.equal(items.length, 1, context);
  const [item] = items;
  assert.ok(item !== undefined, context);
  return item;
};

// 図にある VPC の中が、図と同じになっている
const assertMirrors = (
  state: MemoryNetworkState,
  configuration: PrivateDatabaseConfiguration,
  context: string,
): void => {
  assertNoDuplicates(state, context);
  const vpcResourceOf = (vpcId: string) =>
    onlyOne(
      state.vpcs.filter(({ elementId }) => elementId === vpcId),
      `${context}: VPC ${vpcId}`,
    ).resourceId;
  const subnetOfElement = (subnetId: string) =>
    onlyOne(
      state.subnets.filter(({ elementId }) => elementId === subnetId),
      `${context}: サブネット ${subnetId}`,
    );
  const managed = new Set(configuration.elements.filter(isVpc).map(({ id }) => vpcResourceOf(id)));
  const desiredIds = new Set(configuration.elements.map(({ id }) => id));
  configuration.elements.filter(isSubnet).forEach((subnet) => {
    const found = subnetOfElement(subnet.id);
    assert.equal(
      found.vpcResourceId,
      vpcResourceOf(subnet.vpcId),
      `${context}: ${subnet.id} の VPC`,
    );
    assert.equal(found.cidrBlock, subnet.cidrBlock, `${context}: ${subnet.id} の範囲`);
    const tables = state.routeTables.filter(({ associations }) =>
      associations.some(({ subnetResourceId }) => subnetResourceId === found.resourceId),
    );
    if (!subnet.routesToInternet) {
      assert.deepEqual(tables, [], `${context}: ${subnet.id} は経路表を持たない`);
      return;
    }
    const table = onlyOne(tables, `${context}: ${subnet.id} の経路表`);
    const gateway = onlyOne(
      state.internetGateways.filter(({ elementId }) => elementId === subnet.vpcId),
      `${context}: ${subnet.vpcId} のゲートウェイ`,
    );
    assert.equal(table.elementId, subnet.vpcId, context);
    assert.deepEqual(table.internetGatewayResourceIds, [gateway.resourceId], context);
    assert.deepEqual(gateway.attachedVpcResourceIds, [vpcResourceOf(subnet.vpcId)], context);
  });
  const securityGroupOfElement = (instanceId: string) =>
    onlyOne(
      state.securityGroups.filter(({ elementId }) => elementId === instanceId),
      `${context}: セキュリティグループ ${instanceId}`,
    );
  configuration.elements.filter(isEc2Instance).forEach((instance) => {
    const found = onlyOne(
      state.instances.filter((i) => i.elementId === instance.id && !i.terminated),
      `${context}: EC2 ${instance.id}`,
    );
    const subnet = subnetOfElement(instance.subnetId);
    assert.equal(found.subnetResourceId, subnet.resourceId, `${context}: ${instance.id} の所属`);
    assert.equal(found.publicIp, instance.publicIp, `${context}: ${instance.id} のパブリック IP`);
    const group = securityGroupOfElement(instance.id);
    assert.equal(
      group.vpcResourceId,
      subnet.vpcResourceId,
      `${context}: ${instance.id} のグループ`,
    );
    assert.deepEqual(
      found.securityGroupResourceIds,
      [group.resourceId],
      `${context}: ${instance.id} の入っているグループ`,
    );
    // 別の VPC のグループは送り元にできないので、同じ VPC からの接続だけが許可になる
    assert.deepEqual(
      group.ingress.map(ingressKeyOf).toSorted(),
      configuration.connections
        .filter(({ to }) => to === instance.id)
        .flatMap(({ from, port }) => {
          if (from.kind === "internet") {
            return [ingressKeyOf({ source: INTERNET_SOURCE, port })];
          }
          const source = securityGroupOfElement(from.id);
          return source.vpcResourceId === group.vpcResourceId
            ? [
                ingressKeyOf({
                  source: { kind: "securityGroup", resourceId: source.resourceId },
                  port,
                }),
              ]
            : [];
        })
        .toSorted(),
      `${context}: ${instance.id} の受信の許可`,
    );
  });
  state.subnets
    .filter(({ vpcResourceId }) => managed.has(vpcResourceId))
    .forEach(({ elementId }) => {
      assert.ok(
        desiredIds.has(elementId),
        `${context}: 外したサブネット ${elementId} が残っています`,
      );
    });
  state.instances
    .filter(({ vpcResourceId, terminated }) => !terminated && managed.has(vpcResourceId))
    .forEach(({ elementId }) => {
      assert.ok(desiredIds.has(elementId), `${context}: 外した EC2 ${elementId} が動いています`);
    });
  state.securityGroups
    .filter(({ vpcResourceId }) => managed.has(vpcResourceId))
    .forEach(({ elementId }) => {
      assert.ok(
        desiredIds.has(elementId),
        `${context}: 外した EC2 ${elementId} のグループが残っています`,
      );
    });
};

const assertAllAvailable = (
  result: PrivateDatabaseApplyResult,
  configuration: PrivateDatabaseConfiguration,
  context: string,
): void => {
  assert.deepEqual(
    Object.keys(result.elements).toSorted(),
    configuration.elements.map(({ id }) => id).toSorted(),
    context,
  );
  Object.entries(result.elements).forEach(([id, state]) => {
    assert.equal(state.status, "available", `${context}: ${id} ${JSON.stringify(state)}`);
  });
};

// 手順の数だけ、その手順の前とあとで止めてから反映し直す
const assertConvergesFromEveryStop = async (
  network: MemoryPrivateNetwork,
  configuration: PrivateDatabaseConfiguration,
  context: string,
): Promise<void> => {
  const { steps } = planApply(configuration, await network.observe());
  for (const atCall of steps.keys()) {
    for (const when of STOP_MODES) {
      const stopAt = `${context} / ${atCall} 手順目の${when === "before" ? "前" : "あと"}で止める`;
      const trial = network.copy({ atCall, when });
      const stopped = await applyConfiguration(trial, configuration);
      assert.deepEqual(
        stopped.steps.map(({ outcome }) => outcome),
        steps.map((_, index) => {
          if (index < atCall) return "done";
          return index === atCall ? "failed" : "skipped";
        }),
        stopAt,
      );
      assertNoDuplicates(trial.state(), stopAt);
      trial.stopInterrupting();
      const retried = await applyConfiguration(trial, configuration);
      // 図に無いリソースを片付ける手順の失敗は、要素の状態に出ないので、手順の結果も確かめる
      assert.deepEqual(
        retried.steps.filter(({ outcome }) => outcome !== "done"),
        [],
        stopAt,
      );
      assertAllAvailable(retried, configuration, stopAt);
      assertMirrors(trial.state(), configuration, stopAt);
    }
  }
};

test("生成した構成を順に反映すると、どの手順の前やあとで止めても、反映し直せば図のとおりに一つずつ揃う", async () => {
  for (const index of Array.from({ length: CONFIGURATION_COUNT }).keys()) {
    const random = randomFrom(SEED + index);
    const issueId = idIssuer();
    const network = createMemoryPrivateNetwork();
    const history = { configuration: randomConfiguration(random, issueId) };
    for (const edit of Array.from({ length: EDITS_PER_CONFIGURATION }).keys()) {
      const context = `KUMUZU_SEED=${SEED + index} の ${edit} 回目`;
      const { configuration } = history;
      await assertConvergesFromEveryStop(network, configuration, context);
      assertAllAvailable(await applyConfiguration(network, configuration), configuration, context);
      assertMirrors(network.state(), configuration, context);
      assert.deepEqual(planApply(configuration, await network.observe()).steps, [], context);
      const change = pick(random, EDITS);
      assert.ok(change);
      history.configuration = privateDatabaseConfigurationSchema.parse(
        change(configuration, random, issueId),
      );
    }
  }
});

test("同じ構成を二度反映しても、リソースは増えず、同じ ID を返す", async () => {
  const network = createMemoryPrivateNetwork();
  const first = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);
  const created = network.state();

  const second = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  assert.deepEqual(network.state(), created);
  assert.deepEqual(second.elements, first.elements);
  assert.deepEqual(second.steps, []);
});

test("ゲートウェイが外から消されても、反映し直すと新しいゲートウェイへ経路を付け替えて揃う", async () => {
  const applied = createMemoryPrivateNetwork();
  await applyConfiguration(applied, PRIVATE_DATABASE_CONFIGURATION);
  const network = createMemoryPrivateNetwork(
    null,
    { ...applied.state(), internetGateways: [] },
    100,
  );

  const result = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  assert.deepEqual(
    result.steps.map(({ outcome }) => outcome),
    ["done", "done", "done"],
  );
  assert.match(
    result.steps.at(-1)?.description ?? "",
    /前の igw-\S+ からインターネットゲートウェイへ付け替える/,
  );
  assertMirrors(network.state(), PRIVATE_DATABASE_CONFIGURATION, "付け替えたあと");
});

test("EC2 を別のサブネットへ移すと、前のインスタンスの ID を入れ替えとして返す", async () => {
  const network = createMemoryPrivateNetwork();
  const before = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);
  const previous = before.elements[WEB_SERVER.id];
  assert.ok(previous?.status === "available");
  const moved = {
    ...WITHOUT_CONNECTIONS,
    elements: PRIVATE_DATABASE_CONFIGURATION.elements.map((element) =>
      element.id === WEB_SERVER.id ? { ...WEB_SERVER, subnetId: PRIVATE_SUBNET.id } : element,
    ),
  };

  const after = await applyConfiguration(network, moved);

  const web = after.elements[WEB_SERVER.id];
  assert.ok(web?.status === "available");
  assert.notEqual(web.resourceId, previous.resourceId);
  assert.deepEqual(web.replacedResourceIds, [previous.resourceId]);
  assert.deepEqual(after.elements[DATABASE_SERVER.id], before.elements[DATABASE_SERVER.id]);
  assertMirrors(network.state(), moved, "移したあと");
});

test("手順が失敗したら、その要素に理由を示し、後ろの手順の要素には止まった手順を示す", async () => {
  const fresh = planApply(
    PRIVATE_DATABASE_CONFIGURATION,
    await createMemoryPrivateNetwork().observe(),
  );
  const runWebServer = fresh.steps.findIndex(
    (step) => step.action === "runInstance" && step.instanceId === WEB_SERVER.id,
  );
  const network = createMemoryPrivateNetwork({ atCall: runWebServer, when: "before" });

  const result = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  const failedStep = result.steps[runWebServer];
  assert.ok(failedStep?.outcome === "failed");
  assert.ok(failedStep.description.includes(WEB_SERVER.label));
  assert.deepEqual(result.elements[WEB_SERVER.id], { status: "failed", reason: failedStep.reason });
  [MAIN_VPC.id, PUBLIC_SUBNET.id, PRIVATE_SUBNET.id].forEach((id) => {
    assert.equal(result.elements[id]?.status, "available", id);
  });
  const database = result.elements[DATABASE_SERVER.id];
  assert.ok(database?.status === "failed");
  assert.ok(database.reason.includes(failedStep.description));
  assert.deepEqual(
    result.steps.slice(runWebServer + 1).map(({ outcome }) => outcome),
    ["skipped"],
  );
});

test("今の状態を読めなければ、手順を実行せず、すべての要素を失敗にする", async () => {
  const network: MemoryPrivateNetwork = {
    ...createMemoryPrivateNetwork(),
    observe: async () => {
      throw new Error("接続できません");
    },
  };

  const result = await applyConfiguration(network, PRIVATE_DATABASE_CONFIGURATION);

  assert.deepEqual(result.steps, []);
  assert.deepEqual(network.state().vpcs, []);
  Object.values(result.elements).forEach((state) => {
    assert.ok(state.status === "failed" && state.reason.includes("接続できません"));
  });
});

const appWith = (network: MemoryPrivateNetwork) =>
  createRunnerApp({
    backend: LOCAL_EMULATOR_BACKEND,
    checkEmulatorHealth: async () => ({ reachable: true }),
    gateway: createMemoryGateway(),
    now: () => new Date(),
    worldBoss: worldBossDependencies(),
    privateNetwork: network,
  });

const postApply = (network: MemoryPrivateNetwork, body: unknown) =>
  appWith(network).request(`${PRIVATE_DATABASE_API_BASE}/apply`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("POST /api/private-database/apply は構成を反映し、要素ごとの状態を返す", async () => {
  const network = createMemoryPrivateNetwork();

  const response = await postApply(network, PRIVATE_DATABASE_CONFIGURATION);

  assert.equal(response.status, 200);
  const result = privateDatabaseApplyResultSchema.parse(await response.json());
  assertAllAvailable(result, PRIVATE_DATABASE_CONFIGURATION, "反映");
});

test("POST /api/private-database/apply は所属先の無い構成を 400 で断る", async () => {
  const network = createMemoryPrivateNetwork();

  const response = await postApply(network, { elements: [WEB_SERVER], ...WITHOUT_CONNECTIONS });

  assert.equal(response.status, 400);
  assert.deepEqual(network.state().instances, []);
});

test("同時に届いた反映は一つずつ行い、二重に作らない", async () => {
  const network = createMemoryPrivateNetwork();
  const app = appWith(network);
  const post = () =>
    app.request(`${PRIVATE_DATABASE_API_BASE}/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(PRIVATE_DATABASE_CONFIGURATION),
    });

  const responses = await Promise.all([post(), post(), post()]);

  assert.deepEqual(
    responses.map(({ status }) => status),
    [200, 200, 200],
  );
  assertMirrors(network.state(), PRIVATE_DATABASE_CONFIGURATION, "同時の反映");
});
