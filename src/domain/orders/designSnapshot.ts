import { elementIdSchema } from "../elementId.ts";
import { z } from "zod";
import { serviceKindSchema, type Design } from "./design.ts";
import { resourceNameOf } from "./resourceName.ts";

export const designSnapshotSchema = z.object({
  nodes: z.array(
    z.object({
      id: elementIdSchema,
      kind: serviceKindSchema,
      label: z.string(),
      resourceName: z.string(),
    }),
  ),
  connections: z.array(z.object({ sourceNodeId: elementIdSchema, targetNodeId: elementIdSchema })),
});
export type DesignSnapshot = z.infer<typeof designSnapshotSchema>;

const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

// 配送経路を決める情報だけを写す。座標と接続線の ID は経路に関係しないので含めない
export const snapshotDesign = (design: Design): DesignSnapshot => ({
  nodes: design.nodes
    .map((node) => ({
      id: node.id,
      kind: node.kind,
      label: node.label,
      resourceName: resourceNameOf(node),
    }))
    .sort((left, right) => byText(left.id, right.id)),
  connections: design.connections
    .map(({ sourceNodeId, targetNodeId }) => ({ sourceNodeId, targetNodeId }))
    .sort((left, right) =>
      byText(
        `${left.sourceNodeId}>${left.targetNodeId}`,
        `${right.sourceNodeId}>${right.targetNodeId}`,
      ),
    ),
});

export const isSameConfiguration = (left: DesignSnapshot, right: DesignSnapshot): boolean =>
  JSON.stringify(left) === JSON.stringify(right);
