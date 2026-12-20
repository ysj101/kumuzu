import { EMPTY_BATTLE_DESIGN, placePart, removePart } from "./designDraft.ts";
import { CanvasHeading } from "../design/CanvasHeading.tsx";
import type { WorldBossConfiguration } from "../../domain/worldBoss/configuration.ts";
import {
  INITIAL_CONFIGURATION,
  disconnectComponents,
  moveComponent,
  renameResource,
} from "../../domain/worldBoss/configurationEditing.ts";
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

  onChange: (configuration: WorldBossConfiguration) => void;
};

export const ConfigurationCanvas = ({
  configuration,

  onChange,
}: ConfigurationCanvasProps) => {
  const connecting = useConnecting(configuration, onChange);
  const editing = connecting.sourceNodeId || connecting.choice || connecting.refusal;
  const load = (next: WorldBossConfiguration) => {
    connecting.cancel();
    connecting.dismissRefusal();
    onChange(next);
  };
  const size = canvasSizeOf({ nodes: [...INITIAL_CONFIGURATION.nodes, ...configuration.nodes] });

  return (
    <section id="challenge-design" tabIndex={-1} className="design-area" aria-label="構成">
      <CanvasHeading
        hint={null}
        resetDisabled={configuration === EMPTY_BATTLE_DESIGN && !editing}
        onReset={() => load(EMPTY_BATTLE_DESIGN)}
        nodes={configuration.nodes.length}
        connections={configuration.connections.length}
      />
      <ConfigurationPalette
        connecting={connecting}
        configuration={configuration}
        onAdd={(kind, position) => {
          const updated = placePart(configuration, kind, newElementId(), position);
          onChange(updated);
          const added = updated.nodes.at(-1);
          if (!position && added)
            requestAnimationFrame(() =>
              document
                .getElementById(`boss-card-${added.id}`)
                ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
            );
        }}
        onLoad={load}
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
              onRemove={() => {
                connecting.cancel();
                connecting.dismissRefusal();
                onChange(removePart(configuration, node.id));
              }}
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
