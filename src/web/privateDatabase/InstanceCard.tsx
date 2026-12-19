import type { Ec2Instance } from "../../domain/privateDatabase/configuration.ts";
import { ConnectButton, type ConnectActions } from "../design/ConnectButton.tsx";
import type { Point } from "../design/geometry.ts";
import { NameField } from "../design/NameField.tsx";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { boundsOf, translated } from "./areaLayout.ts";
import { ElementStatusBadge } from "./ApplyStatusViews.tsx";
import type { ElementStatus } from "./applyStatus.ts";
import { ELEMENT_KIND_LABEL } from "./placement.ts";
import type { DragHandlers } from "./useAreaDrag.ts";

type InstanceCardProps = ConnectActions & {
  instance: Ec2Instance;
  status: ElementStatus;
  offset: Point;
  dragHandlers: DragHandlers;
  dragging: boolean;
  refused: boolean;
  onRename: (label: string) => void;
  onPublicIpChange: (publicIp: boolean) => void;
  onRemove: () => void;
};

export const InstanceCard = (props: InstanceCardProps) => {
  const { instance } = props;
  const { x, y, width, height } = translated(boundsOf(instance), props.offset);
  return (
    <article
      className="node-card instance-card"
      data-state={props.status.state}
      data-connecting={props.connectingRole}
      data-dragging={props.dragging || undefined}
      data-refused={props.refused || undefined}
      data-node-id={instance.id}
      aria-label={`${ELEMENT_KIND_LABEL.ec2Instance} ${instance.label}`}
      style={{ left: x, top: y, width, height }}
    >
      <div className="node-handle" {...props.dragHandlers}>
        <span className="area-glyph" data-kind="ec2Instance" aria-hidden="true" />
        <span>{ELEMENT_KIND_LABEL.ec2Instance}</span>
      </div>
      <NameField key={instance.label} label={instance.label} onRename={props.onRename} />
      <div className="instance-facts">
        <label className="public-ip-toggle">
          <input
            type="checkbox"
            checked={instance.publicIp}
            onChange={(event) => props.onPublicIpChange(event.target.checked)}
          />
          パブリック IP
        </label>
        <ElementStatusBadge status={props.status} />
      </div>
      <div className="area-actions">
        <ConnectButton {...props} />
        <RemoveButton label={instance.label} onRemove={props.onRemove} />
      </div>
    </article>
  );
};
