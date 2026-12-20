import { RemoveButton } from "../../design/RemoveButton.tsx";
import { REQUEST } from "../guideProgress.ts";
import { ConnectButton } from "../../design/ConnectButton.tsx";
import type { GuideStep } from "../guideProgress.ts";
import { PlacementHint, usePlacement } from "./PlacementHint.tsx";
import { PaletteItem } from "../../design/PaletteItem.tsx";
import { CanvasHeading, EmptyCanvas } from "../../design/CanvasHeading.tsx";
import { useState } from "react";
import {
  EMPTY_DESIGN,
  SERVICE_KIND_LABEL,
  serviceKindSchema,
  type Design,
  type ServiceKind,
} from "../../../domain/orders/design.ts";
import {
  addNode,
  connectNodes,
  moveNode,
  removeConnection,
  removeNode,
  renameNode,
} from "../../../domain/orders/designEditing.ts";
import { ConnectionArrowMarker } from "../../design/ConnectionArrow.tsx";
import { ConnectionLabel, ConnectionStroke } from "./ConnectionLine.tsx";
import { connectionStatusOf, nodeStatusOf } from "./elementStatus.ts";
import { canvasSizeOf, type Point } from "../../design/geometry.ts";
import { newElementId } from "../../design/newElementId.ts";
import { connectingRoleOf } from "../../design/connectingRole.ts";
import { NodeCard } from "./NodeCard.tsx";
import { ServiceGlyph } from "../../design/ServiceGlyph.tsx";
import type { DesignApplication } from "./useAppliedDesign.ts";

const PALETTE_GLYPH_SIZE_PX = 48;

type DesignCanvasProps = {
  targetId: string | null;
  onTarget: (id: string | null) => void;
  step?: GuideStep;
  connectingFrom: string | null;
  setConnectingFrom: (id: string | null) => void;
  design: Design;
  application: DesignApplication;
  onChange: (design: Design) => void;
};

export const DesignCanvas = ({
  design,
  targetId,
  onTarget,
  application,
  onChange,
  step,
  connectingFrom,
  setConnectingFrom,
}: DesignCanvasProps) => {
  const placing = step === "snsTopic" || step === "sqsQueue" ? step : undefined;
  const { ref, position, start, width } = usePlacement(placing);
  const add = (kind: ServiceKind, point?: Point) => {
    const id = newElementId();
    const updated = addNode(design, id, kind, placing ? position : point);
    onChange(
      placing ? renameNode(updated, id, kind === "snsTopic" ? "orders" : "shipping") : updated,
    );
  };
  const [refusal, setRefusal] = useState<string | null>(null);
  const { applied, configurationKey, retry } = application;
  const size = canvasSizeOf(design);
  const target = design.nodes.find((n) => n.id === targetId);

  const connectTo = (targetNodeId: string, source = connectingFrom) => {
    if (source === null) {
      return;
    }
    if (source === REQUEST) {
      if (step && design.nodes.find((n) => n.id === targetNodeId)?.kind !== "snsTopic") return;
      onTarget(targetNodeId);
      setConnectingFrom(null);
      setRefusal(null);
      return;
    }
    const attempt = connectNodes(design, newElementId(), source, targetNodeId);
    setConnectingFrom(null);
    setRefusal(attempt.connected ? null : attempt.reason);
    if (attempt.connected) {
      onChange(attempt.design);
    }
  };

  return (
    <section
      ref={ref}
      id="challenge-design"
      tabIndex={-1}
      className="design-area"
      aria-label="構成"
    >
      <CanvasHeading
        nodes={design.nodes.length}
        connections={design.connections.length}
        resetDisabled={!design.nodes.length && !connectingFrom && !refusal}
        onReset={() => {
          setConnectingFrom(null);
          setRefusal(null);
          onChange(EMPTY_DESIGN);
        }}
      />
      <div className="palette">
        {serviceKindSchema.options.map((kind) => (
          <PaletteItem
            key={kind}
            disabled={!!step && placing !== kind}
            highlighted={placing === kind}
            onAdd={(point) => add(kind, point)}
          >
            <ServiceGlyph kind={kind} sizePx={PALETTE_GLYPH_SIZE_PX} />
            {SERVICE_KIND_LABEL[kind]}
          </PaletteItem>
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
        <div className="request-source" aria-label="ユーザーリクエスト" role="group">
          <strong>
            <small>ユーザーリクエスト</small>注文する
          </strong>
          {target && <span>→ {target.label}</span>}
          {target ? (
            !step && (
              <RemoveButton
                label={`ユーザーリクエストから ${target.label} への接続`}
                onRemove={() => {
                  setConnectingFrom(null);
                  onTarget(null);
                }}
              />
            )
          ) : design.nodes.length === 0 ? (
            <span>まずSNSかSQSを配置</span>
          ) : (
            (!step || step === "request" || step === "requestTarget") &&
            (!connectingFrom || connectingFrom === REQUEST) && (
              <span data-highlight={step === "request" || undefined}>
                <ConnectButton
                  connectingRole={connectingRoleOf(connectingFrom, REQUEST)}
                  onStartConnecting={() => setConnectingFrom(REQUEST)}
                  onConnectHere={() => {}}
                  onDropConnection={(id) => connectTo(id, REQUEST)}
                />
              </span>
            )
          )}
        </div>
        <div
          className="canvas"
          style={{
            minWidth: size.width,
            minHeight: placing ? Math.max(size.height, position.y + 206) : size.height,
          }}
        >
          {placing ? (
            <PlacementHint
              kind={placing}
              position={position}
              start={start}
              width={width}
              onPlace={() => add(placing)}
            />
          ) : (
            design.nodes.length === 0 && <EmptyCanvas />
          )}
          <svg
            className="connection-layer"
            width={size.width}
            height={size.height}
            aria-hidden="true"
          >
            <ConnectionArrowMarker />
            {target && (
              <path
                className="request-link"
                d={`M 110 0 L ${target.position.x + 116} ${target.position.y}`}
                markerEnd="url(#connection-arrow)"
              />
            )}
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
              step={step}
              status={nodeStatusOf(applied, configurationKey, node.id)}
              connectingRole={connectingRoleOf(connectingFrom, node.id)}
              onRename={(label) => onChange(renameNode(design, node.id, label))}
              onMove={(position) => onChange(moveNode(design, node.id, position))}
              onRemove={() => {
                setConnectingFrom(null);
                onChange(removeNode(design, node.id));
              }}
              onStartConnecting={() => {
                setRefusal(null);
                setConnectingFrom(node.id);
              }}
              onConnectHere={() => connectTo(node.id)}
              onDropConnection={(target) => connectTo(target, node.id)}
              onRetry={retry}
            />
          ))}
        </div>
      </div>
    </section>
  );
};
