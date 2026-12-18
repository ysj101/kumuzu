import type { ConnectingRole } from "../../design/connectingRole.ts";
import { SERVICE_KIND_LABEL, type DesignNode } from "../../../domain/orders/design.ts";
import type { ElementStatus } from "./elementStatus.ts";
import { NODE_WIDTH } from "../../design/geometry.ts";
import { NameField } from "../../design/NameField.tsx";
import { ServiceGlyph } from "../../design/ServiceGlyph.tsx";
import { StatusLine } from "./StatusLine.tsx";
import { useCardDrag } from "../../design/useCardDrag.ts";

const CARD_GLYPH_SIZE_PX = 28;

type NodeCardProps = {
  node: DesignNode;
  status: ElementStatus;
  connectingRole: ConnectingRole;
  onRename: (label: string) => void;
  onMove: (position: DesignNode["position"]) => void;
  onRemove: () => void;
  onStartConnecting: () => void;
  onConnectHere: () => void;
  onRetry: () => void;
};

export const NodeCard = (props: NodeCardProps) => {
  const { node, status, connectingRole } = props;
  const dragHandlers = useCardDrag(node.position, props.onMove);

  return (
    <article
      className="node-card"
      data-state={status.state}
      data-connecting={connectingRole}
      data-node-id={node.id}
      aria-label={`${SERVICE_KIND_LABEL[node.kind]} ${node.label}`}
      style={{ left: node.position.x, top: node.position.y, width: NODE_WIDTH }}
    >
      <div className="node-handle" {...dragHandlers}>
        <ServiceGlyph kind={node.kind} sizePx={CARD_GLYPH_SIZE_PX} />
        <span>{SERVICE_KIND_LABEL[node.kind]}</span>
      </div>
      <NameField key={node.label} label={node.label} onRename={props.onRename} />
      <StatusLine status={status} availableLabel="利用可能" onRetry={props.onRetry} />
      <div className="node-actions">
        {connectingRole === "candidate" ? (
          <button type="button" className="primary" onClick={props.onConnectHere}>
            ここへつなぐ
          </button>
        ) : (
          <button
            type="button"
            className="quiet"
            disabled={connectingRole === "source"}
            onClick={props.onStartConnecting}
          >
            つなぐ
          </button>
        )}
        <button type="button" className="quiet" onClick={props.onRemove}>
          図から外す
        </button>
      </div>
    </article>
  );
};
