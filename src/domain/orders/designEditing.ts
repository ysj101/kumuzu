import { firstFreeLabel } from "../defaultLabel.ts";
import { isAlreadyConnected, judgeConnection } from "./connectionRules.ts";
import type { Design, DesignNode, ServiceKind } from "./design.ts";

const DEFAULT_LABEL_STEM: Record<ServiceKind, string> = { sqsQueue: "queue", snsTopic: "topic" };

const LAYOUT_ORIGIN = 32;
const LAYOUT_ROW_STEP = 220;
// 流れが左から右へ読めるよう、発行する側（トピック）を左、受け取る側（キュー）を右の列に置く。
// 列の間は、接続の意味を書く札が収まる幅を空ける
const LAYOUT_COLUMN_X: Record<ServiceKind, number> = { snsTopic: LAYOUT_ORIGIN, sqsQueue: 488 };

export const defaultLabelOf = (design: Design, kind: ServiceKind): string =>
  firstFreeLabel(
    DEFAULT_LABEL_STEM[kind],
    design.nodes.map((node) => node.label),
  );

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

type EditableNode = Pick<DesignNode, "id" | "label" | "position">;
type Editable<T> = { nodes: T[]; connections: Design["connections"] };
const updateNode = <T extends EditableNode>(
  design: Editable<T>,
  nodeId: string,
  change: Partial<Pick<DesignNode, "position" | "label">>,
): Editable<T> => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, ...change } : node)),
});

export const renameNode = <T extends EditableNode>(
  design: Editable<T>,
  nodeId: string,
  label: string,
): Editable<T> => updateNode(design, nodeId, { label: label.trim() });

export const moveNode = <T extends EditableNode>(
  design: Editable<T>,
  nodeId: string,
  position: DesignNode["position"],
): Editable<T> =>
  updateNode(design, nodeId, {
    position: { x: Math.max(0, position.x), y: Math.max(0, position.y) },
  });

// ノードを外すと、そのノードにつながる接続も図から消える
export const removeNode = <T extends EditableNode>(
  design: Editable<T>,
  nodeId: string,
): Editable<T> => ({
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

export const removeConnection = <T extends EditableNode>(
  design: Editable<T>,
  connectionId: string,
): Editable<T> => ({
  ...design,
  connections: design.connections.filter((connection) => connection.id !== connectionId),
});
