import { RemoveButton } from "../../design/RemoveButton.tsx";
import { judgeConnection } from "../../../domain/orders/connectionRules.ts";
import { messaging, type Diagram } from "../../../domain/orders/diagram.ts";
import { type DesignConnection } from "../../../domain/orders/design.ts";
import { ArrowStroke } from "../../design/ConnectionArrow.tsx";
import type { ElementStatus } from "./elementStatus.ts";
import { anchorOf, midpointOf, type Point } from "../../design/geometry.ts";
import { StatusLine } from "./StatusLine.tsx";

type Ends = { from: Point; to: Point; label: string; action: string | null };

const endsOf = (design: Diagram, connection: DesignConnection): Ends | undefined => {
  const source = design.nodes.find((n) => n.id === connection.sourceNodeId);
  const target = design.nodes.find((n) => n.id === connection.targetNodeId);
  return source === undefined || target === undefined
    ? undefined
    : {
        action:
          source.kind === "ec2"
            ? target.kind === "rds"
              ? "保存"
              : target.kind === "snsTopic"
                ? "発行"
                : "送信"
            : null,
        from: anchorOf(source),
        to: anchorOf(target),
        label: `${source.label} から ${target.label} への接続`,
      };
};

type ConnectionProps = { design: Diagram; connection: DesignConnection; status: ElementStatus };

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
  if (ends.action)
    return (
      <div
        className="store-link"
        data-connection-id={connection.id}
        style={{ left: middle.x, top: middle.y }}
      >
        {ends.action}
        <RemoveButton label={ends.label} onRemove={props.onRemove} />
      </div>
    );
  const judgement = judgeConnection(
    messaging(design),
    connection.sourceNodeId,
    connection.targetNodeId,
  );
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
