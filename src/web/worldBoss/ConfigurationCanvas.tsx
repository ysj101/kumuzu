import { CanvasHeading } from "../design/CanvasHeading.tsx";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import {
  addResource,
  disconnectComponents,
  moveComponent,
  removeResource,
  renameResource,
} from "../../domain/worldBoss/configurationEditing.ts";
import type { ConfigurationProblem } from "../../domain/worldBoss/configurationResolution.ts";
import { ConnectionArrowMarker } from "../design/ConnectionArrow.tsx";
import { canvasSizeOf } from "../design/geometry.ts";
import { newElementId } from "../design/newElementId.ts";
import { connectingRoleOf } from "../design/connectingRole.ts";
import { ComponentCard } from "./ComponentCard.tsx";
import { ConfigurationPalette } from "./ConfigurationPalette.tsx";
import { OperationLabel, OperationStroke } from "./OperationLine.tsx";
import { useConnecting } from "./useConnecting.ts";

type ConfigurationCanvasProps = {
  configuration: WorldBossConfiguration;
  problems: ConfigurationProblem[];
  onChange: (configuration: WorldBossConfiguration) => void;
};

function nextStep(configuration: WorldBossConfiguration, problem?: ConfigurationProblem) {
  if (!problem) return "実験を選ぼう";
  const node = configuration.nodes.find((item) => item.id === problem.nodeId);
  if (
    problem.kind === "missingConnection" &&
    (node?.kind === "aoiTerminal" || node?.kind === "renTerminal") &&
    !configuration.connections.some(
      (line) => line.sourceNodeId === node.id && line.operation === "sendAttack",
    )
  ) {
    return `${node.label}を受付につなごう`;
  }
  if (
    problem.kind === "missingConnection" &&
    node?.kind === "reception" &&
    !configuration.connections.some(
      (line) =>
        line.operation === "storeAcceptedAttack" ||
        line.operation === "receiveStoredAttack" ||
        line.operation === "updateHpConditionally",
    )
  ) {
    return configuration.nodes.some((item) => item.kind === "dynamoDbTable")
      ? "受付をDynamoDB テーブルにつなごう"
      : "DynamoDB テーブルを置こう";
  }
  return problem.message;
}

export const ConfigurationCanvas = ({
  configuration,
  problems,
  onChange,
}: ConfigurationCanvasProps) => {
  const connecting = useConnecting(configuration, onChange);
  const size = canvasSizeOf(configuration);

  return (
    <section className="design-area" aria-label="構成">
      <CanvasHeading
        hint={
          connecting.sourceNodeId || connecting.choice || connecting.refusal
            ? null
            : nextStep(configuration, problems[0])
        }
        nodes={configuration.nodes.length}
        connections={configuration.connections.length}
      />
      <ConfigurationPalette
        connecting={connecting}
        onAddResource={(kind, position) =>
          onChange(addResource(configuration, newElementId(), kind, position))
        }
        onLoad={(loaded) => {
          connecting.cancel();
          connecting.dismissRefusal();
          onChange(loaded);
        }}
      />
      {connecting.refusal !== null && (
        <p className="refusal" role="alert">
          <span>接続できません：{connecting.refusal}</span>
          <button type="button" className="quiet" onClick={connecting.dismissRefusal}>
            閉じる
          </button>
        </p>
      )}
      <div className="canvas-scroll">
        <div className="canvas" style={{ minWidth: size.width, minHeight: size.height }}>
          <svg
            className="connection-layer"
            width={size.width}
            height={size.height}
            aria-hidden="true"
          >
            <ConnectionArrowMarker />
            {configuration.connections.map((connection) => (
              <OperationStroke
                key={connection.id}
                configuration={configuration}
                connection={connection}
              />
            ))}
          </svg>
          {configuration.connections.map((connection) => (
            <OperationLabel
              key={connection.id}
              configuration={configuration}
              connection={connection}
              onRemove={() => onChange(disconnectComponents(configuration, connection.id))}
            />
          ))}
          {configuration.nodes.map((node) => (
            <ComponentCard
              key={node.id}
              node={node}

              connectingRole={connectingRoleOf(connecting.sourceNodeId, node.id)}
              onRename={(label) => onChange(renameResource(configuration, node.id, label))}
              onMove={(position) => onChange(moveComponent(configuration, node.id, position))}
              onRemove={() => onChange(removeResource(configuration, node.id))}
              onStartConnecting={() => connecting.begin(node.id)}
              onConnectHere={() => connecting.connectTo(node.id)}
              onDropConnection={(target) => connecting.connectTo(target, node.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
