import { useRef, useState, type PointerEvent } from "react";
import { SERVICE_KIND_LABEL, type DesignNode } from "../../domain/design.ts";
import type { ElementStatus } from "./elementStatus.ts";
import { NODE_WIDTH } from "./geometry.ts";
import { ServiceGlyph } from "./ServiceGlyph.tsx";
import { StatusLine } from "./StatusLine.tsx";

const CARD_GLYPH_SIZE_PX = 28;

export type ConnectingRole = "idle" | "source" | "candidate";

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

type Drag = { startX: number; startY: number; origin: DesignNode["position"] };

const NameField = ({ label, onRename }: { label: string; onRename: (label: string) => void }) => {
  const [draft, setDraft] = useState(label);
  return (
    <input
      className="node-name"
      aria-label="名前"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      // 名前はリソース名になる。入力途中の文字列ごとにリソースを作らないよう、確定してから反映する
      onBlur={() => onRename(draft)}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
    />
  );
};

export const NodeCard = (props: NodeCardProps) => {
  const { node, status, connectingRole } = props;
  const drag = useRef<Drag | null>(null);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, origin: node.position };
  };
  const continueDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== null) {
      props.onMove({
        x: drag.current.origin.x + event.clientX - drag.current.startX,
        y: drag.current.origin.y + event.clientY - drag.current.startY,
      });
    }
  };
  const endDrag = () => {
    drag.current = null;
  };

  return (
    <article
      className="node-card"
      data-state={status.state}
      data-connecting={connectingRole}
      data-node-id={node.id}
      aria-label={`${SERVICE_KIND_LABEL[node.kind]} ${node.label}`}
      style={{ left: node.position.x, top: node.position.y, width: NODE_WIDTH }}
    >
      <div
        className="node-handle"
        onPointerDown={startDrag}
        onPointerMove={continueDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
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
