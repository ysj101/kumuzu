import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { NODE_WIDTH, NODE_HEIGHT_ALLOWANCE, type Point } from "./geometry.ts";
import { useCanvasDrag, type Gesture } from "./useCanvasDrag.ts";

// キャンバスの表示位置には、ページと構成図の両方のスクロール量が反映されている。
const placementOf = ({ canvas, pointer }: Gesture): Point | null => {
  const { x, y } = pointer;
  if (!canvas.contains(document.elementFromPoint(x, y))) return null;
  const bounds = canvas.getBoundingClientRect();
  const clamp = (center: number, size: number, limit: number) =>
    Math.round(Math.max(0, Math.min(center - size / 2, limit - size)));
  return {
    x: clamp(x - bounds.left, NODE_WIDTH, bounds.width),
    y: clamp(y - bounds.top, NODE_HEIGHT_ALLOWANCE, bounds.height),
  };
};

type Props = {
  id?: string;
  disabled?: boolean;
  highlighted?: boolean;
  children: ReactNode;
  onAdd: (position?: Point) => void;
};

export const PaletteItem = ({ children, onAdd, disabled, highlighted, id }: Props) => {
  const { drag, handlers, activate } = useCanvasDrag(
    (current) => {
      const position = placementOf(current);
      if (position) onAdd(position);
    },
    () => onAdd(),
  );
  const position = drag && placementOf(drag);
  return (
    <>
      <button
        type="button"
        id={id}
        className="palette-item"
        disabled={disabled}
        data-highlight={highlighted || undefined}
        title="構成図へドラッグして配置、またはクリックして自動配置"
        {...handlers}
        onClick={activate}
      >
        {children}
      </button>
      {drag &&
        createPortal(
          <div
            aria-hidden="true"
            className="placement-preview"
            data-valid={!!position}
            style={
              position
                ? {
                    position: "absolute",
                    left: position.x,
                    top: position.y,
                    width: NODE_WIDTH,
                    height: NODE_HEIGHT_ALLOWANCE,
                  }
                : { position: "fixed", left: drag.pointer.x, top: drag.pointer.y }
            }
          >
            {children}
          </div>,
          position ? drag.canvas : document.body,
        )}
    </>
  );
};
