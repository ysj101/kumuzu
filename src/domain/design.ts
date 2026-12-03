import { z } from "zod";

export const serviceKindSchema = z.enum(["sqsQueue", "snsTopic"]);
export type ServiceKind = z.infer<typeof serviceKindSchema>;

export const SERVICE_KIND_LABEL: Record<ServiceKind, string> = {
  sqsQueue: "SQS キュー",
  snsTopic: "SNS トピック",
};

// リソース名にそのまま埋め込むので、AWS の命名規則に収まる文字と長さに限る
export const elementIdSchema = z.string().regex(/^[a-z0-9]{4,16}$/);

export const designNodeSchema = z.object({
  id: elementIdSchema,
  kind: serviceKindSchema,
  label: z.string(),
  position: z.object({ x: z.number(), y: z.number() }),
});
export type DesignNode = z.infer<typeof designNodeSchema>;

export const designConnectionSchema = z.object({
  id: elementIdSchema,
  sourceNodeId: elementIdSchema,
  targetNodeId: elementIdSchema,
});
export type DesignConnection = z.infer<typeof designConnectionSchema>;

const duplicatedIds = (ids: string[]): string[] => [
  ...new Set(ids.filter((id, index) => ids.indexOf(id) !== index)),
];

export const designSchema = z
  .object({
    nodes: z.array(designNodeSchema),
    connections: z.array(designConnectionSchema),
  })
  .superRefine((design, context) => {
    const nodeIds = design.nodes.map((node) => node.id);
    const elementIds = [...nodeIds, ...design.connections.map((connection) => connection.id)];
    duplicatedIds(elementIds).forEach((id) => {
      context.addIssue({ code: "custom", message: `要素の ID が重複しています: ${id}` });
    });
    design.connections
      .flatMap((connection) => [connection.sourceNodeId, connection.targetNodeId])
      .filter((nodeId) => !nodeIds.includes(nodeId))
      .forEach((nodeId) => {
        context.addIssue({ code: "custom", message: `接続先のノードがありません: ${nodeId}` });
      });
  });
export type Design = z.infer<typeof designSchema>;

export const EMPTY_DESIGN: Design = { nodes: [], connections: [] };

export const findNode = (design: Design, nodeId: string): DesignNode | undefined =>
  design.nodes.find((node) => node.id === nodeId);
