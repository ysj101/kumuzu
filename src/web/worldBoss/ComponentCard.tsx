import { COMPONENT_KIND_LABEL, isLocalComponentKind } from "../../domain/worldBoss/component.ts";
import type { ConfigurationNode } from "../../domain/worldBoss/configuration.ts";
import { isPlayer } from "./designDraft.ts";
import { NODE_WIDTH } from "../design/geometry.ts";
import { NameField } from "../design/NameField.tsx";
import { ConnectButton, type ConnectActions } from "../design/ConnectButton.tsx";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { useCardDrag } from "../design/useCardDrag.ts";
import { ComponentGlyph } from "./ComponentGlyph.tsx";

const CARD_GLYPH_SIZE_PX = 28;

type ComponentCardProps = ConnectActions & {
  node: ConfigurationNode;

  onRename: (label: string) => void;
  onMove: (position: ConfigurationNode["position"]) => void;
  onRemove: () => void;
};

export const ComponentCard = (props: ComponentCardProps) => {
  const { node, connectingRole } = props;
  const dragHandlers = useCardDrag(node.position, props.onMove);
  const local = isLocalComponentKind(node.kind);

  return (
    <article
      className="node-card component-card"
      data-origin={local ? "local" : "aws"}
      id={`boss-card-${node.id}`}
      tabIndex={-1}
      data-connecting={connectingRole}
      data-node-id={node.id}
      aria-label={local ? node.label : `${COMPONENT_KIND_LABEL[node.kind]} ${node.label}`}
      style={{ left: node.position.x, top: node.position.y, width: NODE_WIDTH }}
    >
      <div className="node-handle" {...dragHandlers}>
        <ComponentGlyph kind={node.kind} sizePx={CARD_GLYPH_SIZE_PX} />
        <span className={local ? "local-title" : undefined}>
          {local ? node.label : COMPONENT_KIND_LABEL[node.kind]}
        </span>
      </div>
      {!local && <NameField key={node.label} label={node.label} onRename={props.onRename} />}
      <div className="node-actions">
        <ConnectButton {...props} />
        {isPlayer(node.kind) && <small>攻撃 → 受付</small>}
        {!isPlayer(node.kind) && <RemoveButton label={node.label} onRemove={props.onRemove} />}
      </div>
    </article>
  );
};
