import { VPC_CIDR_BLOCK, type Subnet } from "../../domain/privateDatabase/configuration.ts";
import type { Point } from "../design/geometry.ts";
import { NameField } from "../design/NameField.tsx";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { FRAME_LAYOUT, translated } from "./areaLayout.ts";
import { ElementStatusBadge } from "./ApplyStatusViews.tsx";
import type { ElementStatus } from "./applyStatus.ts";
import { ELEMENT_KIND_LABEL, type AreaFrame as Frame } from "./placement.ts";
import { ResizeHandle } from "./ResizeHandle.tsx";
import type { DragHandlers } from "./useAreaDrag.ts";

type AreaFrameProps = {
  frame: Frame;
  status: ElementStatus;
  offset: Point;
  dragHandlers: DragHandlers;
  resizeHandlers: DragHandlers;
  onResize: (delta: Point) => void;
  dropTarget: boolean;
  dragging: boolean;
  refused: boolean;
  onPlaceHere: (() => void) | null;
  onRename: (label: string) => void;
  onRemove: () => void;
  onRoutesToInternetChange: (routesToInternet: boolean) => void;
};

const InternetToggle = ({
  subnet,
  onChange,
}: {
  subnet: Subnet;
  onChange: (routesToInternet: boolean) => void;
}) => (
  <label className="internet-toggle">
    <input
      type="checkbox"
      checked={subnet.routesToInternet}
      onChange={(event) => onChange(event.target.checked)}
    />
    インターネットへつなぐ
  </label>
);

export const AreaFrame = (props: AreaFrameProps) => {
  const { frame, onPlaceHere } = props;
  const { x, y, width, height } = translated(frame.bounds, props.offset);
  const subnet = frame.kind === "subnet" ? frame : null;
  const name = `${ELEMENT_KIND_LABEL[frame.kind]} ${frame.label}`;
  return (
    <section
      className="area-frame"
      data-kind={frame.kind}
      data-state={props.status.state}
      data-routes-to-internet={subnet?.routesToInternet}
      data-drop-target={props.dropTarget || undefined}
      data-dragging={props.dragging || undefined}
      data-refused={props.refused || undefined}
      aria-label={name}
      style={{ left: x, top: y, width, height }}
    >
      <div className="area-header" style={{ height: FRAME_LAYOUT[frame.kind].headerHeight }}>
        <div className="area-handle" {...props.dragHandlers}>
          {ELEMENT_KIND_LABEL[frame.kind]}
        </div>
        <NameField key={frame.label} label={frame.label} onRename={props.onRename} />
        <code className="area-cidr">{subnet?.cidrBlock ?? VPC_CIDR_BLOCK}</code>
        <ElementStatusBadge status={props.status} />
        {subnet && <InternetToggle subnet={subnet} onChange={props.onRoutesToInternetChange} />}
        <div className="area-actions">
          {onPlaceHere && (
            <button type="button" className="primary" onClick={onPlaceHere}>
              ここに置く
            </button>
          )}
          <RemoveButton label={frame.label} onRemove={props.onRemove} />
        </div>
      </div>
      <ResizeHandle name={name} dragHandlers={props.resizeHandlers} onResize={props.onResize} />
    </section>
  );
};
