import { CONNECTION_OPERATION_LABEL } from "../../domain/worldBoss/component.ts";
import {
  findConfigurationNode,
  type ConfigurationConnection,
  type WorldBossConfiguration,
} from "../../domain/worldBoss/configuration.ts";
import { ArrowStroke } from "../design/ConnectionArrow.tsx";
import { anchorOf, midpointOf, type Point } from "../design/geometry.ts";

type Ends = { from: Point; to: Point };

const endsOf = (
  configuration: WorldBossConfiguration,
  connection: ConfigurationConnection,
): Ends | undefined => {
  const source = findConfigurationNode(configuration, connection.sourceNodeId);
  const target = findConfigurationNode(configuration, connection.targetNodeId);
  return source === undefined || target === undefined
    ? undefined
    : { from: anchorOf(source), to: anchorOf(target) };
};

type OperationLineProps = {
  configuration: WorldBossConfiguration;
  connection: ConfigurationConnection;
};

export const OperationStroke = ({ configuration, connection }: OperationLineProps) => {
  const ends = endsOf(configuration, connection);
  return ends === undefined ? null : (
    <ArrowStroke from={ends.from} to={ends.to} state="available" />
  );
};

export const OperationLabel = (props: OperationLineProps & { onRemove: () => void }) => {
  const { configuration, connection } = props;
  const ends = endsOf(configuration, connection);
  if (ends === undefined) {
    return null;
  }
  const middle = midpointOf(ends.from, ends.to);
  return (
    <div
      className="connection-label operation-label"
      data-connection-id={connection.id}
      data-operation={connection.operation}
      style={{ left: middle.x, top: middle.y }}
    >
      <p className="operation-name">{CONNECTION_OPERATION_LABEL[connection.operation]}</p>
      <button
        type="button"
        className="quiet"
        aria-label={`「${CONNECTION_OPERATION_LABEL[connection.operation]}」の接続を外す`}
        onClick={props.onRemove}
      >
        外す
      </button>
    </div>
  );
};
