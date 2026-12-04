import { z } from "zod";
import {
  configurationConnectionSchema,
  configurationNodeSchema,
  configurationShapeProblemsOf,
  type WorldBossConfiguration,
} from "./configuration.ts";

// 実行に付ける構成の版。実行先を決める情報だけを持ち、座標と接続線の ID は含めない
export const worldBossConfigurationSnapshotSchema = z
  .object({
    nodes: z.array(configurationNodeSchema.omit({ position: true })),
    connections: z.array(configurationConnectionSchema.omit({ id: true })),
  })
  .superRefine((snapshot, context) => {
    const nodeIds = snapshot.nodes.map((node) => node.id);
    configurationShapeProblemsOf(snapshot, nodeIds).forEach((message) => {
      context.addIssue({ code: "custom", message });
    });
  });
export type WorldBossConfigurationSnapshot = z.infer<typeof worldBossConfigurationSnapshotSchema>;

const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

type SnapshotConnection = WorldBossConfigurationSnapshot["connections"][number];

const connectionOrderKeyOf = (connection: SnapshotConnection): string =>
  [connection.sourceNodeId, connection.targetNodeId, connection.operation].join(">");

export const snapshotConfiguration = (
  configuration: WorldBossConfiguration,
): WorldBossConfigurationSnapshot => ({
  nodes: configuration.nodes
    .map(({ id, kind, label }) => ({ id, kind, label }))
    .sort((left, right) => byText(left.id, right.id)),
  connections: configuration.connections
    .map(({ sourceNodeId, targetNodeId, operation }) => ({ sourceNodeId, targetNodeId, operation }))
    .sort((left, right) => byText(connectionOrderKeyOf(left), connectionOrderKeyOf(right))),
});

export const isSameWorldBossConfiguration = (
  left: WorldBossConfigurationSnapshot,
  right: WorldBossConfigurationSnapshot,
): boolean => JSON.stringify(left) === JSON.stringify(right);
