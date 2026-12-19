import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  isAwsResourceKind,
  type AwsResourceKind,
  type ConnectionOperation,
  type LocalComponentKind,
} from "./component.ts";
import type { ConfigurationNode, WorldBossConfiguration } from "./configuration.ts";
import { judgeConfigurationConnection } from "./configurationConnectionRules.ts";

type Position = ConfigurationNode["position"];

const LAYOUT_ROW_STEP = 220;
const TERMINAL_COLUMN_X = 24;
const RECEPTION_COLUMN_X = 406;
const STORE_COLUMN_X = 788;
const FIRST_ROW_Y = 32;
const MIDDLE_ROW_Y = 142;
const LOWER_ROW_Y = MIDDLE_ROW_Y + LAYOUT_ROW_STEP * 2;
const NOTIFIER_ROW_BELOW_RECEPTION_Y = 442;

// 受付の下。通知配送から二人の端末への線が、端末の部品や、攻撃を送る線の札と重ならない位置。
// キューを受付の下に置く構成では、受付からキューへの線と重なるので使わない
export const NOTIFIER_POSITION_BELOW_RECEPTION: Position = {
  x: RECEPTION_COLUMN_X,
  y: NOTIFIER_ROW_BELOW_RECEPTION_Y,
};

// 攻撃の流れが左から右へ読めるよう、端末を左、受付を中央、確定状態を持つ側を右に置く。
// 下の段は、受付の下にキュー、テーブルの下に集計ワーカーが来る
const LOCAL_COMPONENT_POSITION: Record<LocalComponentKind, Position> = {
  aoiTerminal: { x: TERMINAL_COLUMN_X, y: FIRST_ROW_Y },
  renTerminal: { x: TERMINAL_COLUMN_X, y: FIRST_ROW_Y + LAYOUT_ROW_STEP },
  notifier: { x: TERMINAL_COLUMN_X, y: FIRST_ROW_Y + LAYOUT_ROW_STEP * 2 },
  reception: { x: RECEPTION_COLUMN_X, y: MIDDLE_ROW_Y },
  tallyWorker: { x: STORE_COLUMN_X, y: LOWER_ROW_Y },
};

export const LOCAL_COMPONENT_ID: Record<LocalComponentKind, string> = {
  aoiTerminal: "aoiterminal",
  renTerminal: "renterminal",
  reception: "reception",
  tallyWorker: "tallyworker",
  notifier: "notifier",
};

const localNode = (kind: LocalComponentKind): ConfigurationNode => ({
  id: LOCAL_COMPONENT_ID[kind],
  kind,
  label: COMPONENT_KIND_LABEL[kind],
  position: LOCAL_COMPONENT_POSITION[kind],
});

// 実行用の構成には全処理が必要。自主設計の初期配置は designDraft で別に管理する
export const INITIAL_CONFIGURATION: WorldBossConfiguration = {
  nodes: [
    localNode("aoiTerminal"),
    localNode("renTerminal"),
    localNode("reception"),
    localNode("tallyWorker"),
    localNode("notifier"),
  ],
  connections: [],
};

const FIRST_RESOURCE_POSITION: Record<AwsResourceKind, Position> = {
  dynamoDbTable: { x: STORE_COLUMN_X, y: MIDDLE_ROW_Y },
  sqsQueue: { x: RECEPTION_COLUMN_X, y: LOWER_ROW_Y },
};

const DEFAULT_LABEL_STEM: Record<AwsResourceKind, string> = {
  dynamoDbTable: "boss-table",
  sqsQueue: "attack-queue",
};

export const defaultResourceLabelOf = (
  configuration: WorldBossConfiguration,
  kind: AwsResourceKind,
): string => {
  const labels = configuration.nodes.map((node) => node.label);
  const candidates = Array.from(
    { length: configuration.nodes.length + 1 },
    (_unused, index) => `${DEFAULT_LABEL_STEM[kind]}-${index + 1}`,
  );
  return candidates.find((candidate) => !labels.includes(candidate)) ?? DEFAULT_LABEL_STEM[kind];
};

// その種別の列で、既存の部品と重ならない最初の行
export const nextResourcePosition = (
  configuration: WorldBossConfiguration,
  kind: AwsResourceKind,
): Position => {
  const first = FIRST_RESOURCE_POSITION[kind];
  const takenRows = configuration.nodes
    .filter((node) => node.position.x === first.x)
    .map((node) => node.position.y);
  const rows = Array.from(
    { length: takenRows.length + 1 },
    (_unused, row) => first.y + row * LAYOUT_ROW_STEP,
  );
  return { x: first.x, y: rows.find((y) => !takenRows.includes(y)) ?? first.y };
};

export const addResource = (
  configuration: WorldBossConfiguration,
  id: string,
  kind: AwsResourceKind,
  position = nextResourcePosition(configuration, kind),
): WorldBossConfiguration => ({
  ...configuration,
  nodes: [
    ...configuration.nodes,
    {
      id,
      kind,
      label: defaultResourceLabelOf(configuration, kind),
      position,
    },
  ],
});

const isResourceNode = (configuration: WorldBossConfiguration, nodeId: string): boolean =>
  configuration.nodes.some((node) => node.id === nodeId && isAwsResourceKind(node.kind));

const updateNode = (
  configuration: WorldBossConfiguration,
  nodeId: string,
  change: Partial<ConfigurationNode>,
): WorldBossConfiguration => ({
  ...configuration,
  nodes: configuration.nodes.map((node) => (node.id === nodeId ? { ...node, ...change } : node)),
});

// 名前を付けられるのは AWS リソースだけ。ローカル処理部品の名前は変えない
export const renameResource = (
  configuration: WorldBossConfiguration,
  nodeId: string,
  label: string,
): WorldBossConfiguration =>
  isResourceNode(configuration, nodeId)
    ? updateNode(configuration, nodeId, { label: label.trim() })
    : configuration;

export const moveComponent = (
  configuration: WorldBossConfiguration,
  nodeId: string,
  position: Position,
): WorldBossConfiguration =>
  updateNode(configuration, nodeId, {
    position: { x: Math.max(0, position.x), y: Math.max(0, position.y) },
  });

// AWS リソースを外すと、そこにつながる接続も図から消える。ローカル処理部品は外せない
export const removeResource = (
  configuration: WorldBossConfiguration,
  nodeId: string,
): WorldBossConfiguration =>
  isResourceNode(configuration, nodeId)
    ? {
        nodes: configuration.nodes.filter((node) => node.id !== nodeId),
        connections: configuration.connections.filter(
          (connection) => connection.sourceNodeId !== nodeId && connection.targetNodeId !== nodeId,
        ),
      }
    : configuration;

export type ComponentConnectionAttempt =
  { connected: true; configuration: WorldBossConfiguration } | { connected: false; reason: string };

export type NewConnection = {
  sourceNodeId: string;
  targetNodeId: string;
  operation: ConnectionOperation;
};

const isAlreadyConnected = (configuration: WorldBossConfiguration, added: NewConnection): boolean =>
  configuration.connections.some(
    (connection) =>
      connection.sourceNodeId === added.sourceNodeId &&
      connection.targetNodeId === added.targetNodeId &&
      connection.operation === added.operation,
  );

export const connectComponents = (
  configuration: WorldBossConfiguration,
  id: string,
  added: NewConnection,
): ComponentConnectionAttempt => {
  const judgement = judgeConfigurationConnection(
    configuration.nodes,
    added.sourceNodeId,
    added.targetNodeId,
  );
  if (!judgement.allowed) {
    return { connected: false, reason: judgement.reason };
  }
  if (!judgement.operations.includes(added.operation)) {
    const reason = `この端点の組に「${CONNECTION_OPERATION_LABEL[added.operation]}」は引けません`;
    return { connected: false, reason };
  }
  if (isAlreadyConnected(configuration, added)) {
    return { connected: false, reason: "すでに接続されています" };
  }
  return {
    connected: true,
    configuration: {
      ...configuration,
      connections: [...configuration.connections, { id, ...added }],
    },
  };
};

export const disconnectComponents = (
  configuration: WorldBossConfiguration,
  connectionId: string,
): WorldBossConfiguration => ({
  ...configuration,
  connections: configuration.connections.filter((connection) => connection.id !== connectionId),
});
