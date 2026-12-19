import { RemoveButton } from "../../design/RemoveButton.tsx";
import { judgeConnection } from "../../../domain/orders/connectionRules.ts";
import { findNode, type Design, type DesignConnection } from "../../../domain/orders/design.ts";
import { ArrowStroke } from "../../design/ConnectionArrow.tsx";
import type { ElementStatus } from "./elementStatus.ts";
import { anchorOf, midpointOf, type Point } from "../../design/geometry.ts";
import { StatusLine } from "./StatusLine.tsx";

type Ends = { from: Point; to: Point; label: string };

const endsOf = (design: Design, connection: DesignConnection): Ends | undefined => {
  const source = findNode(design, connection.sourceNodeId);
  const target = findNode(design, connection.targetNodeId);
  return source === undefined || target === undefined
    ? undefined
    : {
        from: anchorOf(source),
        to: anchorOf(target),
        label: `${source.label} から ${target.label} への接続`,
      };
};

type ConnectionProps = { design: Design; connection: DesignConnection; status: ElementStatus };

export const ConnectionStroke = ({ design, connection, status }: ConnectionProps) => {
  const ends = endsOf(design, connection);
  if (ends === undefined) {
    return null;
  }
  return <ArrowStroke from={ends.from} to={ends.to} state={status.state} />;
};

type ConnectionLabelProps = ConnectionProps & { onRemove: () => void; onRetry: () => void };

export const ConnectionLabel = (props: ConnectionLabelProps) => {
  const { design, connection, status } = props;
  const ends = endsOf(design, connection);
  if (ends === undefined) {
    return null;
  }
  const middle = midpointOf(ends.from, ends.to);
  const judgement = judgeConnection(design, connection.sourceNodeId, connection.targetNodeId);
  return (
    <div
      className="connection-label"
      data-state={status.state}
      data-connection-id={connection.id}
      style={{ left: middle.x, top: middle.y }}
    >
      <p className="connection-meaning">
        {judgement.allowed ? judgement.meaning : judgement.reason}
      </p>
      <div className="connection-footer">
        <StatusLine status={status} availableLabel="購読中" onRetry={props.onRetry} />
        <RemoveButton label={ends.label} onRemove={props.onRemove} />
      </div>
    </div>
  );
};
