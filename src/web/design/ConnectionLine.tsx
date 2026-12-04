import { judgeConnection } from "../../domain/connectionRules.ts";
import { findNode, type Design, type DesignConnection } from "../../domain/design.ts";
import type { ElementStatus } from "./elementStatus.ts";
import { anchorOf, midpointOf, type Point } from "./geometry.ts";
import { StatusLine } from "./StatusLine.tsx";

type Ends = { from: Point; to: Point };

const endsOf = (design: Design, connection: DesignConnection): Ends | undefined => {
  const source = findNode(design, connection.sourceNodeId);
  const target = findNode(design, connection.targetNodeId);
  return source === undefined || target === undefined
    ? undefined
    : { from: anchorOf(source), to: anchorOf(target) };
};

type ConnectionProps = { design: Design; connection: DesignConnection; status: ElementStatus };

export const ConnectionStroke = ({ design, connection, status }: ConnectionProps) => {
  const ends = endsOf(design, connection);
  if (ends === undefined) {
    return null;
  }
  const middle = midpointOf(ends.from, ends.to);
  return (
    <polyline
      className="connection-stroke"
      data-state={status.state}
      points={`${ends.from.x},${ends.from.y} ${middle.x},${middle.y} ${ends.to.x},${ends.to.y}`}
      markerMid="url(#connection-arrow)"
    />
  );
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
        <button type="button" className="quiet" onClick={props.onRemove}>
          接続を外す
        </button>
      </div>
    </div>
  );
};
