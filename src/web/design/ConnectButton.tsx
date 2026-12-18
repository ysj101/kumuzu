import { createPortal } from "react-dom";
import type { ConnectingRole } from "./connectingRole.ts";
import type { Point } from "./geometry.ts";
import { useCanvasDrag, type Gesture } from "./useCanvasDrag.ts";

const targetAt = ({ canvas, source }: Gesture, { x, y }: Point) => {
  // ポインターを捕捉している間、イベントの宛先は常に始点の要素になる。
  const card = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-node-id]");
  return card && canvas.contains(card) && card !== source ? card : null;
};

// 中心から相手へ引いた直線と枠の交点。仮線をカードの文字に重ねない。
const edgeOf = (box: DOMRect, toward: Point): Point => {
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const dx = toward.x - x;
  const dy = toward.y - y;
  const scale = Math.max(1, (Math.abs(dx) * 2) / box.width, (Math.abs(dy) * 2) / box.height);
  return { x: x + dx / scale, y: y + dy / scale };
};

const previewOf = (drag: Gesture) => {
  const { canvas, source, pointer } = drag;
  const bounds = canvas.getBoundingClientRect();
  const target = targetAt(drag, pointer)?.getBoundingClientRect();
  const from = edgeOf(source.getBoundingClientRect(), pointer);
  const to = target ? edgeOf(target, from) : pointer;
  return {
    from: { x: from.x - bounds.left, y: from.y - bounds.top },
    to: { x: to.x - bounds.left, y: to.y - bounds.top },
    highlight: target && {
      x: target.left - bounds.left - 3,
      y: target.top - bounds.top - 3,
      width: target.width + 6,
      height: target.height + 6,
    },
  };
};

const Preview = ({ drag }: { drag: Gesture }) => {
  const line = previewOf(drag);
  return createPortal(
    <svg className="connection-preview" aria-hidden="true">
      {line.highlight && <rect {...line.highlight} rx="12" />}
      <line
        x1={line.from.x}
        y1={line.from.y}
        x2={line.to.x}
        y2={line.to.y}
        markerEnd="url(#connection-arrow)"
      />
      <circle cx={line.from.x} cy={line.from.y} r="5" />
    </svg>,
    drag.canvas,
  );
};

export type ConnectActions = {
  connectingRole: ConnectingRole;
  onStartConnecting: () => void;
  onConnectHere: () => void;
  onDropConnection: (targetId: string) => void;
};

export const ConnectButton = ({
  connectingRole,
  onStartConnecting,
  onConnectHere,
  onDropConnection,
}: ConnectActions) => {
  const { drag, handlers, activate } = useCanvasDrag((current) => {
    const target = targetAt(current, current.pointer);
    if (target?.dataset.nodeId) onDropConnection(target.dataset.nodeId);
  }, onStartConnecting);
  if (connectingRole === "candidate")
    return (
      <button type="button" className="primary" onClick={onConnectHere}>
        ここへつなぐ
      </button>
    );
  return (
    <>
      <button
        type="button"
        className="quiet connect-handle"
        disabled={connectingRole === "source"}
        title="相手のカードへドラッグ、またはクリックして接続先を選択"
        {...handlers}
        onClick={activate}
      >
        <svg
          width="18"
          height="14"
          viewBox="0 0 20 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="4" cy="7" r="3" />
          <path d="M7 7h11m-5-5 5 5-5 5" />
        </svg>
        つなぐ
      </button>
      {connectingRole === "idle" &&
        ["top", "right", "bottom", "left"].map((side) => (
          <span
            key={side}
            className="connect-edge"
            data-side={side}
            aria-hidden="true"
            title="相手のカードへドラッグして接続"
            {...handlers}
          />
        ))}
      {drag && <Preview drag={drag} />}
    </>
  );
};
