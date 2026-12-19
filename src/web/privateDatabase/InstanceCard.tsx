import type { Ec2Instance } from "../../domain/privateDatabase/configuration.ts";
import type { Point } from "../design/geometry.ts";
import { NameField } from "../design/NameField.tsx";
import { boundsOf, translated } from "./areaLayout.ts";
import { ElementStatusBadge } from "./ApplyStatusViews.tsx";
import type { ElementStatus } from "./applyStatus.ts";
import { ELEMENT_KIND_LABEL } from "./placement.ts";
import type { DragHandlers } from "./useAreaDrag.ts";

type InstanceCardProps = {
  instance: Ec2Instance;
  status: ElementStatus;
  offset: Point;
  dragHandlers: DragHandlers;
  dragging: boolean;
  refused: boolean;
  onRename: (label: string) => void;
  onRemove: () => void;
};

export const InstanceCard = (props: InstanceCardProps) => {
  const { instance } = props;
  const { x, y, width, height } = translated(boundsOf(instance), props.offset);
  return (
    <article
      className="node-card instance-card"
      data-state={props.status.state}
      data-dragging={props.dragging || undefined}
      data-refused={props.refused || undefined}
      aria-label={`${ELEMENT_KIND_LABEL.ec2Instance} ${instance.label}`}
      style={{ left: x, top: y, width, height }}
    >
      <div className="node-handle" {...props.dragHandlers}>
        <span className="area-glyph" data-kind="ec2Instance" aria-hidden="true" />
        <span>{ELEMENT_KIND_LABEL.ec2Instance}</span>
      </div>
      <NameField key={instance.label} label={instance.label} onRename={props.onRename} />
      <div className="area-actions">
        <ElementStatusBadge status={props.status} />
        <button type="button" className="quiet" onClick={props.onRemove}>
          図から外す
        </button>
      </div>
    </article>
  );
};
