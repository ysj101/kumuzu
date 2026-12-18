import { SERVICE_KIND_LABEL } from "./design.ts";
import type { DesignSnapshot } from "./designSnapshot.ts";

type SnapshotNode = DesignSnapshot["nodes"][number];

const nameOf = (node: SnapshotNode | undefined): string =>
  node === undefined ? "（不明）" : `${node.label}（${SERVICE_KIND_LABEL[node.kind]}）`;

// 過去の実行がどの構成で行われたかを、図なしで読める行にする
export const describeConfiguration = (snapshot: DesignSnapshot): string[] => {
  const nodeOf = (nodeId: string) => snapshot.nodes.find((node) => node.id === nodeId);
  const connectedIds = snapshot.connections.flatMap((connection) => [
    connection.sourceNodeId,
    connection.targetNodeId,
  ]);
  return [
    ...snapshot.connections.map(
      (connection) =>
        `${nameOf(nodeOf(connection.sourceNodeId))} → ${nameOf(nodeOf(connection.targetNodeId))}`,
    ),
    ...snapshot.nodes
      .filter((node) => !connectedIds.includes(node.id))
      .map((node) => `${nameOf(node)}：接続なし`),
  ];
};
