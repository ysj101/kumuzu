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
  const fixedName = isLocalComponentKind(node.kind);
  const player = isPlayer(node.kind);

  return (
    <article
      className="node-card component-card"
      data-origin={player ? "local" : "aws"}
      id={`boss-card-${node.id}`}
      tabIndex={-1}
      data-connecting={connectingRole}
      data-node-id={node.id}
      aria-label={fixedName ? node.label : `${COMPONENT_KIND_LABEL[node.kind]} ${node.label}`}
      style={{ left: node.position.x, top: node.position.y, width: NODE_WIDTH }}
    >
      <div className="node-handle" {...dragHandlers}>
        <ComponentGlyph kind={node.kind} sizePx={CARD_GLYPH_SIZE_PX} />
        <span className={fixedName ? "local-title" : undefined}>
          {fixedName ? node.label : COMPONENT_KIND_LABEL[node.kind]}
        </span>
      </div>
      {!fixedName && <NameField key={node.label} label={node.label} onRename={props.onRename} />}
      <div className="node-actions">
        <ConnectButton {...props} />
        {player && <small>攻撃を送信</small>}
        {!player && <RemoveButton label={node.label} onRemove={props.onRemove} />}
      </div>
    </article>
  );
};
