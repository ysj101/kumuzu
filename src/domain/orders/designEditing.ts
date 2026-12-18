import { isAlreadyConnected, judgeConnection } from "./connectionRules.ts";
import type { Design, DesignNode, ServiceKind } from "./design.ts";

const DEFAULT_LABEL_STEM: Record<ServiceKind, string> = { sqsQueue: "queue", snsTopic: "topic" };

const LAYOUT_ORIGIN = 32;
const LAYOUT_ROW_STEP = 220;
// 流れが左から右へ読めるよう、発行する側（トピック）を左、受け取る側（キュー）を右の列に置く。
// 列の間は、接続の意味を書く札が収まる幅を空ける
const LAYOUT_COLUMN_X: Record<ServiceKind, number> = { snsTopic: LAYOUT_ORIGIN, sqsQueue: 488 };

export const defaultLabelOf = (design: Design, kind: ServiceKind): string => {
  const labels = design.nodes.map((node) => node.label);
  const candidates = Array.from(
    { length: design.nodes.length + 1 },
    (_unused, index) => `${DEFAULT_LABEL_STEM[kind]}-${index + 1}`,
  );
  return candidates.find((candidate) => !labels.includes(candidate)) ?? DEFAULT_LABEL_STEM[kind];
};

// その種別の列で、既存のノードと重ならない最初の行
export const nextNodePosition = (design: Design, kind: ServiceKind): DesignNode["position"] => {
  const x = LAYOUT_COLUMN_X[kind];
  const takenRows = design.nodes
    .filter((node) => node.position.x === x)
    .map((node) => node.position.y);
  const rows = Array.from(
    { length: takenRows.length + 1 },
    (_unused, row) => LAYOUT_ORIGIN + row * LAYOUT_ROW_STEP,
  );
  return { x, y: rows.find((y) => !takenRows.includes(y)) ?? LAYOUT_ORIGIN };
};

export const addNode = (
  design: Design,
  id: string,
  kind: ServiceKind,
  position = nextNodePosition(design, kind),
): Design => ({
  ...design,
  nodes: [...design.nodes, { id, kind, label: defaultLabelOf(design, kind), position }],
});

const updateNode = (design: Design, nodeId: string, change: Partial<DesignNode>): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, ...change } : node)),
});

export const renameNode = (design: Design, nodeId: string, label: string): Design =>
  updateNode(design, nodeId, { label: label.trim() });

export const moveNode = (
  design: Design,
  nodeId: string,
  position: DesignNode["position"],
): Design =>
  updateNode(design, nodeId, {
    position: { x: Math.max(0, position.x), y: Math.max(0, position.y) },
  });

// ノードを外すと、そのノードにつながる接続も図から消える
export const removeNode = (design: Design, nodeId: string): Design => ({
  nodes: design.nodes.filter((node) => node.id !== nodeId),
  connections: design.connections.filter(
    (connection) => connection.sourceNodeId !== nodeId && connection.targetNodeId !== nodeId,
  ),
});

export type ConnectionAttempt =
  { connected: true; design: Design } | { connected: false; reason: string };

export const connectNodes = (
  design: Design,
  id: string,
  sourceNodeId: string,
  targetNodeId: string,
): ConnectionAttempt => {
  const judgement = judgeConnection(design, sourceNodeId, targetNodeId);
  if (!judgement.allowed) {
    return { connected: false, reason: judgement.reason };
  }
  if (isAlreadyConnected(design, sourceNodeId, targetNodeId)) {
    return { connected: false, reason: "すでに接続されています" };
  }
  return {
    connected: true,
    design: {
      ...design,
      connections: [...design.connections, { id, sourceNodeId, targetNodeId }],
    },
  };
};

export const removeConnection = (design: Design, connectionId: string): Design => ({
  ...design,
  connections: design.connections.filter((connection) => connection.id !== connectionId),
});
