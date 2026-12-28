import { RemoveButton } from "../../design/RemoveButton.tsx";
import { ConnectButton } from "../../design/ConnectButton.tsx";
import { PaletteItem } from "../../design/PaletteItem.tsx";
import { CanvasHeading, EmptyCanvas } from "../../design/CanvasHeading.tsx";
import { useState, useRef, useLayoutEffect } from "react";
import { EMPTY_DESIGN, serviceKindSchema } from "../../../domain/orders/design.ts";
import {
  placeService,
  connectServices,
  labels,
  type Diagram,
  type DiagramKind,
  type Lesson,
} from "../../../domain/orders/diagram.ts";
import {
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
import { useCancelOnEscape } from "../../design/useCancelOnEscape.ts";
import { connectingRoleOf } from "../../design/connectingRole.ts";
import { NodeCard } from "./NodeCard.tsx";
import { ServiceGlyph } from "../../design/ServiceGlyph.tsx";
import type { DesignApplication } from "./useAppliedDesign.ts";

const REQUEST = "user-request";
const PALETTE_GLYPH_SIZE_PX = 48;

type DesignCanvasProps = {
  targetId: string | null;
  onTarget: (id: string | null) => void;
  lesson: Lesson;
  connectingFrom: string | null;
  setConnectingFrom: (id: string | null) => void;
  design: Diagram;
  application: DesignApplication;
  onChange: (design: Diagram) => void;
};

export const DesignCanvas = ({
  design,
  targetId,
  onTarget,
  application,
  onChange,
  lesson,
  connectingFrom,
  setConnectingFrom,
}: DesignCanvasProps) => {
  const palette: readonly DiagramKind[] =
    lesson === 0
      ? serviceKindSchema.options
      : lesson === 1
        ? ["ec2", "rds"]
        : lesson === 2
          ? ["ec2", "rds", "sqsQueue"]
          : ["ec2", "rds", "sqsQueue", "snsTopic"];
  const simulated = { state: "available", resourceName: null } as const;
  const statusFor = (line: Diagram["connections"][number]) =>
    design.nodes.some((n) => n.id === line.sourceNodeId && n.kind === "ec2")
      ? simulated
      : connectionStatusOf(applied, configurationKey, line.id);
  const autoPlaced = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!autoPlaced.current) return;
    document
      .querySelector(`[data-node-id="${autoPlaced.current}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    autoPlaced.current = null;
  }, [design]);
  const add = (kind: DiagramKind, point?: Point) => {
    const id = newElementId();
    if (lesson && !point) autoPlaced.current = id;
    onChange(placeService(design, id, kind, point, lesson));
  };
  const [refusal, setRefusal] = useState<string | null>(null);
  const { applied, configurationKey, retry } = application;
  const size = canvasSizeOf(design);
  const target = design.nodes.find((n) => n.id === targetId);

  const cancelConnection = () => setConnectingFrom(null);
  useCancelOnEscape(connectingFrom !== null, cancelConnection);

  const connectTo = (targetNodeId: string, source = connectingFrom) => {
    if (source === null) {
      return;
    }
    if (source === REQUEST) {
      if (lesson && design.nodes.find((n) => n.id === targetNodeId)?.kind !== "ec2") {
        setRefusal("お客さんの注文を受け付けるのはWebサーバーです。");
        setConnectingFrom(null);
        return;
      }
      onTarget(targetNodeId);
      setConnectingFrom(null);
      setRefusal(null);
      return;
    }
    const attempt = connectServices(design, newElementId(), source, targetNodeId);
    setConnectingFrom(null);
    setRefusal(attempt.connected ? null : attempt.reason);
    if (attempt.connected) {
      onChange(attempt.design);
    }
  };

  return (
    <section id="challenge-design" tabIndex={-1} className="design-area" aria-label="構成">
      <CanvasHeading
        nodes={design.nodes.length}
        connections={design.connections.length + (lesson && target ? 1 : 0)}
        resetDisabled={!design.nodes.length && !connectingFrom && !refusal}
        onReset={() => {
          setConnectingFrom(null);
          setRefusal(null);
          onChange(EMPTY_DESIGN);
        }}
      />
      <div className="palette">
        {palette.map((kind) => (
          <PaletteItem key={kind} onAdd={(point) => add(kind, point)}>
            <ServiceGlyph kind={kind} sizePx={PALETTE_GLYPH_SIZE_PX} />
            {labels[kind]}
          </PaletteItem>
        ))}
        {connectingFrom !== null && (
          <p className="connecting-hint" role="status">
            終点にする要素の「ここへつなぐ」を押してください。
            <button type="button" className="quiet" onClick={cancelConnection}>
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
        <div
          className="request-source"
          data-node-id={REQUEST}
          aria-label="ユーザーリクエスト"
          role="group"
        >
          <strong>
            <small>{lesson ? "お客さん" : "ユーザーリクエスト"}</small>注文する
          </strong>
          {target && <span>→ {target.label}</span>}
          {target ? (
            <RemoveButton
              label={`ユーザーリクエストから ${target.label} への接続`}
              onRemove={() => {
                setConnectingFrom(null);
                onTarget(null);
              }}
            />
          ) : design.nodes.length === 0 ? (
            <span>{lesson ? "サービスを配置してみよう" : "まずSNSかSQSを配置"}</span>
          ) : (
            (!connectingFrom || connectingFrom === REQUEST) && (
              <span>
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
            minHeight: size.height,
          }}
        >
          {design.nodes.length === 0 && <EmptyCanvas />}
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
                status={statusFor(connection)}
              />
            ))}
          </svg>
          {design.connections.map((connection) => (
            <ConnectionLabel
              key={connection.id}
              design={design}
              connection={connection}
              status={statusFor(connection)}
              onRemove={() => onChange(removeConnection(design, connection.id))}
              onRetry={retry}
            />
          ))}
          {design.nodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              status={
                node.kind === "ec2" || node.kind === "rds"
                  ? simulated
                  : nodeStatusOf(applied, configurationKey, node.id)
              }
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
