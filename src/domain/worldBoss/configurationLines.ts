import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  type ConnectionOperation,
  type LocalComponentKind,
} from "./component.ts";
import type { ConfigurationProblem } from "./configurationResolution.ts";
import type { WorldBossConfigurationSnapshot } from "./configurationSnapshot.ts";

export type Snapshot = WorldBossConfigurationSnapshot;
export type SnapshotNode = Snapshot["nodes"][number];
export type SnapshotConnection = Snapshot["connections"][number];

export const nameOf = (node: SnapshotNode | undefined): string =>
  node === undefined
    ? "図に無い部品"
    : `「${node.label.trim() === "" ? COMPONENT_KIND_LABEL[node.kind] : node.label}」`;

export const operationNameOf = (operation: ConnectionOperation): string =>
  `「${CONNECTION_OPERATION_LABEL[operation]}」`;

// 検証済みの構成には、ローカル処理部品が種別ごとに必ず 1 個ある
export const localNodeOf = (snapshot: Snapshot, kind: LocalComponentKind): SnapshotNode => {
  const node = snapshot.nodes.find((candidate) => candidate.kind === kind);
  if (node === undefined) {
    throw new Error(`構成にローカル処理部品「${COMPONENT_KIND_LABEL[kind]}」がありません`);
  }
  return node;
};

export const nodeOf = (snapshot: Snapshot, nodeId: string): SnapshotNode | undefined =>
  snapshot.nodes.find((node) => node.id === nodeId);

export const linesFrom = (
  snapshot: Snapshot,
  sourceNodeId: string,
  operation: ConnectionOperation,
): SnapshotConnection[] =>
  snapshot.connections.filter(
    (connection) => connection.sourceNodeId === sourceNodeId && connection.operation === operation,
  );

export const problemAt = (
  kind: ConfigurationProblem["kind"],
  nodeId: string,
  message: string,
): ConfigurationProblem => ({ kind, nodeId, message });
