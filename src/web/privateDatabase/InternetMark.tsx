import type { Internet } from "../../domain/privateDatabase/configuration.ts";
import { ConnectButton, type ConnectActions } from "../design/ConnectButton.tsx";
import type { Point } from "../design/geometry.ts";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { internetBoundsOf, translated } from "./areaLayout.ts";
import { INTERNET_MARK_ID, PALETTE_KIND_LABEL } from "./placement.ts";
import type { DragHandlers } from "./useAreaDrag.ts";

type InternetMarkProps = ConnectActions & {
  internet: Internet;
  offset: Point;
  dragHandlers: DragHandlers;
  dragging: boolean;
  refused: boolean;
  onRemove: () => void;
};

export const InternetMark = (props: InternetMarkProps) => {
  const { x, y, width, height } = translated(internetBoundsOf(props.internet), props.offset);
  return (
    <article
      className="node-card internet-mark"
      data-connecting={props.connectingRole}
      data-dragging={props.dragging || undefined}
      data-refused={props.refused || undefined}
      data-node-id={INTERNET_MARK_ID}
      aria-label={PALETTE_KIND_LABEL.internet}
      style={{ left: x, top: y, width, height }}
    >
      <div className="node-handle" {...props.dragHandlers}>
        <span className="area-glyph" data-kind="internet" aria-hidden="true" />
        <span>{PALETTE_KIND_LABEL.internet}</span>
      </div>
      <div className="area-actions">
        <small>ユーザー</small>
        {/* 送り先にはなれないので、ほかのカードが送り元のあいだは「つなぐ」を出さない */}
        {props.connectingRole !== "candidate" && <ConnectButton {...props} />}
        <RemoveButton label={PALETTE_KIND_LABEL.internet} onRemove={props.onRemove} />
      </div>
    </article>
  );
};
