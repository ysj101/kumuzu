import type { GuideStep } from "../guideProgress.ts";
import { ConnectButton, type ConnectActions } from "../../design/ConnectButton.tsx";
import { SERVICE_KIND_LABEL, type DesignNode } from "../../../domain/orders/design.ts";
import type { ElementStatus } from "./elementStatus.ts";
import { NODE_WIDTH } from "../../design/geometry.ts";
import { NameField } from "../../design/NameField.tsx";
import { ServiceGlyph } from "../../design/ServiceGlyph.tsx";
import { StatusLine } from "./StatusLine.tsx";
import { RemoveButton } from "../../design/RemoveButton.tsx";
import { useCardDrag } from "../../design/useCardDrag.ts";

const CARD_GLYPH_SIZE_PX = 28;

type NodeCardProps = ConnectActions & {
  step?: GuideStep;
  node: DesignNode;
  status: ElementStatus;
  onRename: (label: string) => void;
  onMove: (position: DesignNode["position"]) => void;
  onRemove: () => void;
  onRetry: () => void;
};

export const NodeCard = (props: NodeCardProps) => {
  const { node, status, connectingRole, step } = props;
  const dragHandlers = useCardDrag(node.position, props.onMove);

  const highlight =
    ((step === "requestTarget" || step === "connect") && node.kind === "snsTopic") ||
    (step === "target" && node.kind === "sqsQueue");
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
      <div className="node-actions" data-highlight={highlight || undefined}>
        {(!step || highlight || connectingRole === "source") && <ConnectButton {...props} />}
        <RemoveButton label={node.label} onRemove={props.onRemove} />
      </div>
    </article>
  );
};
