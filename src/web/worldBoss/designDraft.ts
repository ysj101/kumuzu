import { isAwsResourceKind, type ComponentKind } from "../../domain/worldBoss/component.ts";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import {
  addResource,
  INITIAL_CONFIGURATION,
  removeResource,
} from "../../domain/worldBoss/configurationEditing.ts";
import { NODE_HEIGHT_ALLOWANCE, NODE_WIDTH, type Point } from "../design/geometry.ts";

export const isPlayer = (kind: ComponentKind) => kind === "aoiTerminal" || kind === "renTerminal";

export const EMPTY_BATTLE_DESIGN: WorldBossConfiguration = {
  nodes: INITIAL_CONFIGURATION.nodes.filter((node) => isPlayer(node.kind)),
  connections: [],
};

// 実行部は全種類の処理を1つずつ持つ。未配置の処理は接続なしで補い、図には戻さない。
export const forExecution = (draft: WorldBossConfiguration): WorldBossConfiguration => ({
  ...draft,
  nodes: [
    ...draft.nodes,
    ...INITIAL_CONFIGURATION.nodes.filter(
      (node) => !draft.nodes.some((item) => item.kind === node.kind),
    ),
  ],
});

export function placePart(
  draft: WorldBossConfiguration,
  kind: ComponentKind,
  id: string,
  position?: Point,
): WorldBossConfiguration {
  if (isAwsResourceKind(kind)) return addResource(draft, id, kind, position);
  const part = INITIAL_CONFIGURATION.nodes.find((node) => node.kind === kind);
  if (!part || draft.nodes.some((node) => node.kind === kind)) return draft;
  const { x, y } = part.position;
  let top = y;
  while (
    !position &&
    draft.nodes.some(
      (node) =>
        Math.abs(node.position.x - x) < NODE_WIDTH &&
        Math.abs(node.position.y - top) < NODE_HEIGHT_ALLOWANCE,
    )
  )
    top += NODE_HEIGHT_ALLOWANCE;
  return { ...draft, nodes: [...draft.nodes, { ...part, position: position ?? { x, y: top } }] };
}

export function removePart(draft: WorldBossConfiguration, id: string): WorldBossConfiguration {
  const part = draft.nodes.find((node) => node.id === id);
  if (!part || isPlayer(part.kind)) return draft;
  if (isAwsResourceKind(part.kind)) return removeResource(draft, id);
  return {
    nodes: draft.nodes.filter((node) => node.id !== id),
    connections: draft.connections.filter(
      (line) => line.sourceNodeId !== id && line.targetNodeId !== id,
    ),
  };
}
