import { RemoveButton } from "../design/RemoveButton.tsx";
import { CONNECTION_OPERATION_LABEL } from "../../domain/worldBoss/component.ts";
import {
  findConfigurationNode,
  type ConfigurationConnection,
  type WorldBossConfiguration,
} from "../../domain/worldBoss/configuration.ts";
import { ArrowStroke } from "../design/ConnectionArrow.tsx";
import { anchorOf, midpointOf, type Point } from "../design/geometry.ts";

type Ends = { from: Point; to: Point; label: string };

const endsOf = (
  configuration: WorldBossConfiguration,
  connection: ConfigurationConnection,
): Ends | undefined => {
  const source = findConfigurationNode(configuration, connection.sourceNodeId);
  const target = findConfigurationNode(configuration, connection.targetNodeId);
  return source === undefined || target === undefined
    ? undefined
    : {
        from: anchorOf(source),
        to: anchorOf(target),
        label: `${source.label} から ${target.label} への接続`,
      };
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
      <RemoveButton
        label={`${ends.label}（${CONNECTION_OPERATION_LABEL[connection.operation]}）`}
        onRemove={props.onRemove}
      />
    </div>
  );
};
