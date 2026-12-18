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
import type { ConnectingRole } from "../design/NodeCard.tsx";
import { ComponentCard } from "./ComponentCard.tsx";
import { ConfigurationPalette } from "./ConfigurationPalette.tsx";
import { OperationLabel, OperationStroke } from "./OperationLine.tsx";
import { useConnecting } from "./useConnecting.ts";

type ConfigurationCanvasProps = {
  configuration: WorldBossConfiguration;
  problems: ConfigurationProblem[];
  onChange: (configuration: WorldBossConfiguration) => void;
};

const connectingRoleOf = (sourceNodeId: string | null, nodeId: string): ConnectingRole => {
  if (sourceNodeId === null) {
    return "idle";
  }
  return sourceNodeId === nodeId ? "source" : "candidate";
};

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
        nodes={configuration.nodes.length}
        connections={configuration.connections.length}
      />
      <ConfigurationPalette
        connecting={connecting}
        onAddResource={(kind) => onChange(addResource(configuration, newElementId(), kind))}
        onLoad={(loaded) => {
          connecting.cancel();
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
              problems={problems.filter((problem) => problem.nodeId === node.id)}
              connectingRole={connectingRoleOf(connecting.sourceNodeId, node.id)}
              onRename={(label) => onChange(renameResource(configuration, node.id, label))}
              onMove={(position) => onChange(moveComponent(configuration, node.id, position))}
              onRemove={() => onChange(removeResource(configuration, node.id))}
              onStartConnecting={() => connecting.begin(node.id)}
              onConnectHere={() => connecting.connectTo(node.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
