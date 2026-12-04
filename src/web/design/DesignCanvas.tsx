import { useState } from "react";
import { SERVICE_KIND_LABEL, serviceKindSchema, type Design } from "../../domain/design.ts";
import {
  addNode,
  connectNodes,
  moveNode,
  removeConnection,
  removeNode,
  renameNode,
} from "../../domain/designEditing.ts";
import { ConnectionLabel, ConnectionStroke } from "./ConnectionLine.tsx";
import { connectionStatusOf, nodeStatusOf } from "./elementStatus.ts";
import { canvasSizeOf } from "./geometry.ts";
import { newElementId } from "./newElementId.ts";
import { NodeCard, type ConnectingRole } from "./NodeCard.tsx";
import { ServiceGlyph } from "./ServiceGlyph.tsx";
import type { DesignApplication } from "./useAppliedDesign.ts";

const PALETTE_GLYPH_SIZE_PX = 48;

type DesignCanvasProps = {
  design: Design;
  application: DesignApplication;
  onChange: (design: Design) => void;
};

const connectingRoleOf = (sourceNodeId: string | null, nodeId: string): ConnectingRole => {
  if (sourceNodeId === null) {
    return "idle";
  }
  return sourceNodeId === nodeId ? "source" : "candidate";
};

export const DesignCanvas = ({ design, application, onChange }: DesignCanvasProps) => {
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { applied, configurationKey, retry } = application;
  const size = canvasSizeOf(design);

  const connectTo = (targetNodeId: string) => {
    if (connectingFrom === null) {
      return;
    }
    const attempt = connectNodes(design, newElementId(), connectingFrom, targetNodeId);
    setConnectingFrom(null);
    setRefusal(attempt.connected ? null : attempt.reason);
    if (attempt.connected) {
      onChange(attempt.design);
    }
  };

  return (
    <section className="design-area" aria-label="構成">
      <div className="palette">
        {serviceKindSchema.options.map((kind) => (
          <button
            key={kind}
            type="button"
            className="palette-item"
            onClick={() => onChange(addNode(design, newElementId(), kind))}
          >
            <ServiceGlyph kind={kind} sizePx={PALETTE_GLYPH_SIZE_PX} />
            {SERVICE_KIND_LABEL[kind]}
          </button>
        ))}
        {connectingFrom !== null && (
          <p className="connecting-hint" role="status">
            終点にする要素の「ここへつなぐ」を押してください。
            <button type="button" className="quiet" onClick={() => setConnectingFrom(null)}>
              やめる
            </button>
          </p>
        )}
      </div>
      {refusal !== null && (
        <p className="refusal" role="alert">
          <span>接続できません：{refusal}</span>
          <button type="button" className="quiet" onClick={() => setRefusal(null)}>
            閉じる
          </button>
        </p>
      )}
      <div className="canvas-scroll">
        <div className="canvas" style={{ minWidth: size.width, minHeight: size.height }}>
          {design.nodes.length === 0 && (
            <p className="canvas-empty">
              上のボタンでサービスを置き、「つなぐ」で接続します。置いた要素は手元のエミュレーターに作られます。
            </p>
          )}
          <svg
            className="connection-layer"
            width={size.width}
            height={size.height}
            aria-hidden="true"
          >
            <defs>
              <marker
                id="connection-arrow"
                viewBox="0 0 10 10"
                refX="5"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path d="M0 0L10 5L0 10z" fill="context-stroke" />
              </marker>
            </defs>
            {design.connections.map((connection) => (
              <ConnectionStroke
                key={connection.id}
                design={design}
                connection={connection}
                status={connectionStatusOf(applied, configurationKey, connection.id)}
              />
            ))}
          </svg>
          {design.connections.map((connection) => (
            <ConnectionLabel
              key={connection.id}
              design={design}
              connection={connection}
              status={connectionStatusOf(applied, configurationKey, connection.id)}
              onRemove={() => onChange(removeConnection(design, connection.id))}
              onRetry={retry}
            />
          ))}
          {design.nodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              status={nodeStatusOf(applied, configurationKey, node.id)}
              connectingRole={connectingRoleOf(connectingFrom, node.id)}
              onRename={(label) => onChange(renameNode(design, node.id, label))}
              onMove={(position) => onChange(moveNode(design, node.id, position))}
              onRemove={() => onChange(removeNode(design, node.id))}
              onStartConnecting={() => {
                setRefusal(null);
                setConnectingFrom(node.id);
              }}
              onConnectHere={() => connectTo(node.id)}
              onRetry={retry}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
