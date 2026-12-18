import { z } from "zod";
import { elementIdSchema } from "../elementId.ts";
import {
  COMPONENT_KIND_LABEL,
  CONNECTION_OPERATION_LABEL,
  componentKindSchema,
  connectionOperationSchema,
  localComponentKindSchema,
  type ComponentKind,
  type ConnectionOperation,
} from "./component.ts";
import { operationsBetween } from "./configurationConnectionRules.ts";

export const configurationNodeSchema = z.object({
  id: elementIdSchema,
  kind: componentKindSchema,
  label: z.string(),
  position: z.object({ x: z.number(), y: z.number() }),
});
export type ConfigurationNode = z.infer<typeof configurationNodeSchema>;

export const configurationConnectionSchema = z.object({
  id: elementIdSchema,
  sourceNodeId: elementIdSchema,
  targetNodeId: elementIdSchema,
  operation: connectionOperationSchema,
});
export type ConfigurationConnection = z.infer<typeof configurationConnectionSchema>;

type ShapeNode = { id: string; kind: ComponentKind };
type ShapeConnection = {
  sourceNodeId: string;
  targetNodeId: string;
  operation: ConnectionOperation;
};
// 座標と接続線の ID を除いた、構成の形。編集中の構成にも、実行に付けた版にも同じ検査を掛ける
export type ConfigurationShape = { nodes: ShapeNode[]; connections: ShapeConnection[] };

const duplicatesOf = (values: string[]): string[] => [
  ...new Set(values.filter((value, index) => values.indexOf(value) !== index)),
];

const localComponentProblemsOf = (nodes: ShapeNode[]): string[] =>
  localComponentKindSchema.options.flatMap((kind) => {
    const count = nodes.filter((node) => node.kind === kind).length;
    if (count === 1) {
      return [];
    }
    return [
      count === 0
        ? `ローカル処理部品「${COMPONENT_KIND_LABEL[kind]}」がありません`
        : `ローカル処理部品「${COMPONENT_KIND_LABEL[kind]}」が複数あります`,
    ];
  });

const connectionKeyOf = ({ sourceNodeId, targetNodeId, operation }: ShapeConnection): string =>
  `${sourceNodeId}>${targetNodeId}:${operation}`;

const connectionProblemsOf = (nodes: ShapeNode[], connection: ShapeConnection): string[] => {
  const source = nodes.find((node) => node.id === connection.sourceNodeId);
  const target = nodes.find((node) => node.id === connection.targetNodeId);
  if (source === undefined || target === undefined) {
    return [`接続の端点が構成にありません: ${connectionKeyOf(connection)}`];
  }
  return operationsBetween(source.kind, target.kind).includes(connection.operation)
    ? []
    : [
        `「${COMPONENT_KIND_LABEL[source.kind]}」から「${COMPONENT_KIND_LABEL[target.kind]}」へ「${CONNECTION_OPERATION_LABEL[connection.operation]}」は引けません`,
      ];
};

export const configurationShapeProblemsOf = (
  { nodes, connections }: ConfigurationShape,
  elementIds: string[],
): string[] => [
  ...duplicatesOf(elementIds).map((id) => `要素の ID が重複しています: ${id}`),
  ...localComponentProblemsOf(nodes),
  ...connections.flatMap((connection) => connectionProblemsOf(nodes, connection)),
  ...duplicatesOf(connections.map(connectionKeyOf)).map(
    (key) => `同じ接続が重複しています: ${key}`,
  ),
];

export const worldBossConfigurationSchema = z
  .object({
    nodes: z.array(configurationNodeSchema),
    connections: z.array(configurationConnectionSchema),
  })
  .superRefine((configuration, context) => {
    const elementIds = [...configuration.nodes, ...configuration.connections].map(
      (element) => element.id,
    );
    configurationShapeProblemsOf(configuration, elementIds).forEach((message) => {
      context.addIssue({ code: "custom", message });
    });
  });
export type WorldBossConfiguration = z.infer<typeof worldBossConfigurationSchema>;

export const findConfigurationNode = (
  configuration: WorldBossConfiguration,
  nodeId: string,
): ConfigurationNode | undefined => configuration.nodes.find((node) => node.id === nodeId);
