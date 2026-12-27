import { useRef, useState } from "react";
import {
  isEc2Instance,
  isSubnet,
  isVpc,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import { ResetDiagramButton } from "../design/ResetDiagramButton.tsx";
import { CanvasTitle } from "../design/CanvasHeading.tsx";
import { connectingRoleOf } from "../design/connectingRole.ts";
import { ConnectionArrowMarker } from "../design/ConnectionArrow.tsx";
import type { Point } from "../design/geometry.ts";
import type { Bounds } from "../design/innermostFrame.ts";
import { newElementId } from "../design/newElementId.ts";
import { useCancelOnEscape } from "../design/useCancelOnEscape.ts";
import { canvasSizeOf, centeredAt, sizeOf } from "./areaLayout.ts";
import { ApplyProgressNotice } from "./ApplyStatusViews.tsx";
import { applyProgressOf, elementStatusOf } from "./applyStatus.ts";
import { arrowBoxesOf, ConnectionLabel, ConnectionStroke } from "./AreaConnection.tsx";
import { AreaFrame } from "./AreaFrame.tsx";
import { AreaPalette } from "./AreaPalette.tsx";
import {
  EMPTY_CONFIGURATION,
  arrowEndsOf,
  connectElements,
  dropPointFor,
  moveElement,
  parentIdOf,
  placeElement,
  removeConnection,
  removeElement,
  removeInternet,
  renameElement,
  resizeFrameBy,
  setPublicIp,
  setRoutesToInternet,
  withDescendants,
  type PlacementEdit,
} from "./configurationEditing.ts";
import { InstanceCard } from "./InstanceCard.tsx";
import { InternetMark } from "./InternetMark.tsx";
import {
  ELEMENT_KIND_LABEL,
  ELEMENT_KINDS,
  INTERNET_MARK_ID,
  isChildKind,
  PALETTE_KIND_LABEL,
  PARENT_KIND,
  type AreaFrame as Frame,
  type ChildKind,
  type PaletteKind,
} from "./placement.ts";
import { portFromText } from "./port.ts";
import { PortPicker } from "./PortPicker.tsx";
import { useAreaDrag, type AreaDrag } from "./useAreaDrag.ts";
import type { ConfigurationApplication } from "./useAppliedConfiguration.ts";

type Configuration = PrivateDatabaseConfiguration;
type AreaCanvasProps = {
  configuration: Configuration;
  application: ConfigurationApplication;
  onChange: (next: Configuration) => void;
};

const NO_OFFSET: Point = { x: 0, y: 0 };
const PREVIEW_ID = "preview0";
const NOTHING_MOVING: ReadonlySet<string> = new Set();
// 枠は構成図の左上より外に出ないので、この点はどの枠にも入らない
const OUTSIDE_EVERY_FRAME: Point = { x: -1, y: -1 };

const deltaOf = ({ start, pointer }: AreaDrag): Point => ({
  x: pointer.x - start.x,
  y: pointer.y - start.y,
});

const attemptOf = (configuration: Configuration, drag: AreaDrag, newId: string): PlacementEdit => {
  const { subject } = drag;
  switch (subject.action) {
    case "place":
      return placeElement(configuration, newId, subject.kind, drag.pointer);
    case "move":
      return moveElement(configuration, subject.id, deltaOf(drag), drag.pointer);
    case "resize":
      return {
        placed: true,
        configuration: resizeFrameBy(configuration, subject.id, deltaOf(drag)),
      };
  }
};

type DropPreview = { targetId: string | null; refused: boolean };
const NO_PREVIEW: DropPreview = { targetId: null, refused: false };

// ドラッグ中に、離したらどの枠の所属になるか、断られるかを先に示す
const dropPreviewOf = (configuration: Configuration, drag: AreaDrag | null): DropPreview => {
  if (drag === null) return NO_PREVIEW;
  const attempt = attemptOf(configuration, drag, PREVIEW_ID);
  if (!attempt.placed) return { targetId: null, refused: true };
  const id = drag.subject.action === "move" ? drag.subject.id : PREVIEW_ID;
  const dropped = attempt.configuration.elements.find((element) => element.id === id);
  return { targetId: dropped ? parentIdOf(dropped) : null, refused: false };
};

const boxStyle = ({ x, y, width, height }: Bounds) => ({ left: x, top: y, width, height });

const summaryOf = (configuration: Configuration): string =>
  [
    ...ELEMENT_KINDS.map(
      (kind) =>
        `${ELEMENT_KIND_LABEL[kind]} ${configuration.elements.filter((e) => e.kind === kind).length}`,
    ),
    `矢印 ${configuration.connections.length}`,
  ].join(" / ");

const AreaEmptyCanvas = () => (
  <div className="canvas-empty area-empty">
    <strong>まず VPC を置きましょう</strong>
    <p>
      上の「VPC」を構成図へドラッグし、その中へサブネット、
      <br />
      サブネットの中へ EC2 インスタンスを入れます。
    </p>
  </div>
);

export const AreaCanvas = ({ configuration, application, onChange }: AreaCanvasProps) => {
  const canvas = useRef<HTMLDivElement>(null);
  const [placingKind, setPlacingKind] = useState<ChildKind | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [pendingArrow, setPendingArrow] = useState<{ from: string; to: string } | null>(null);
  const apply = (edit: PlacementEdit) => {
    setPlacingKind(null);
    setRefusal(edit.placed ? null : edit.reason);
    if (edit.placed) onChange(edit.configuration);
  };
  const { drag, handlersFor, wasDragged } = useAreaDrag(canvas, (dropped) =>
    apply(attemptOf(configuration, dropped, newElementId())),
  );
  const draggedId = drag?.subject.action === "move" ? drag.subject.id : null;
  const moving = draggedId === null ? NOTHING_MOVING : withDescendants(configuration, draggedId);
  const offsetOf = (id: string): Point => (drag && moving.has(id) ? deltaOf(drag) : NO_OFFSET);
  const preview = dropPreviewOf(configuration, drag);
  // 大きさを変えている間は、離したときの大きさで描く
  const shown =
    drag?.subject.action === "resize"
      ? resizeFrameBy(configuration, drag.subject.id, deltaOf(drag))
      : configuration;
  const size = canvasSizeOf(shown);

  const placeNew = (kind: PaletteKind, point: Point) =>
    apply(placeElement(configuration, newElementId(), kind, point));
  const choose = (kind: PaletteKind) => {
    if (!isChildKind(kind)) {
      placeNew(kind, dropPointFor(configuration, kind, null));
    } else if (configuration.elements.some((element) => element.kind === PARENT_KIND[kind])) {
      setRefusal(null);
      setPlacingKind(kind);
    } else {
      placeNew(kind, OUTSIDE_EVERY_FRAME);
    }
  };
  const placeHereFor = (frame: Frame) =>
    placingKind !== null && PARENT_KIND[placingKind] === frame.kind
      ? () => placeNew(placingKind, dropPointFor(configuration, placingKind, frame))
      : null;

  // 送り先が決まったら、ポートを選んでから矢印を引く。断るものは選ぶ前に断る
  const aimAt = (toNodeId: string, fromNodeId = connectingFrom) => {
    if (fromNodeId === null) return;
    setConnectingFrom(null);
    const ends = arrowEndsOf(configuration, fromNodeId, toNodeId);
    setRefusal(ends.placed ? null : ends.reason);
    setPendingArrow(ends.placed ? { from: fromNodeId, to: toNodeId } : null);
  };
  const choosePort = (text: string) => {
    if (pendingArrow === null) return;
    const choice = portFromText(text);
    if (!choice.placed) {
      setRefusal(choice.reason);
      return;
    }
    const edit = connectElements(
      configuration,
      newElementId(),
      pendingArrow.from,
      pendingArrow.to,
      choice.port,
    );
    if (edit.placed) setPendingArrow(null);
    apply(edit);
  };
  const forget = () => {
    setConnectingFrom(null);
    setPendingArrow(null);
  };
  useCancelOnEscape(connectingFrom !== null || pendingArrow !== null, forget);
  const connectActionsFor = (nodeId: string) => ({
    connectingRole: connectingRoleOf(connectingFrom, nodeId),
    onStartConnecting: () => {
      setRefusal(null);
      setPendingArrow(null);
      setConnectingFrom(nodeId);
    },
    onConnectHere: () => aimAt(nodeId),
    onDropConnection: (target: string) => aimAt(target, nodeId),
  });
  const labelOf = (nodeId: string): string =>
    nodeId === INTERNET_MARK_ID
      ? PALETTE_KIND_LABEL.internet
      : (configuration.elements.find(({ id }) => id === nodeId)?.label ?? "");

  // 中身を上に描くので、VPC、サブネット、EC2 の順に並べる
  const frames: Frame[] = [...shown.elements.filter(isVpc), ...shown.elements.filter(isSubnet)];
  const instances = shown.elements.filter(isEc2Instance);
  const statusOf = (element: Configuration["elements"][number]) =>
    elementStatusOf(application.applied, configuration, element);
  const boxOf = arrowBoxesOf(shown, offsetOf);

  return (
    <section id="challenge-design" tabIndex={-1} className="design-area" aria-label="構成">
      <div className="canvas-heading">
        <CanvasTitle />
        {configuration.elements.length > 0 && (
          <span className="drag-hint">
            見出しをドラッグして動かし、枠の右下の角で大きさを変えます
          </span>
        )}
        <div className="canvas-actions">
          <span>{summaryOf(configuration)}</span>
          <ResetDiagramButton
            disabled={
              configuration === EMPTY_CONFIGURATION &&
              !placingKind &&
              !refusal &&
              !connectingFrom &&
              !pendingArrow
            }
            onReset={() => {
              forget();
              setPlacingKind(null);
              setRefusal(null);
              onChange(EMPTY_CONFIGURATION);
            }}
          />
        </div>
      </div>
      <AreaPalette
        placingKind={placingKind}
        handlersFor={handlersFor}
        onChoose={(kind, byPointer) => {
          if (!(byPointer && wasDragged())) choose(kind);
        }}
        onCancelPlacing={() => setPlacingKind(null)}
      />
      <div className="area-notices">
        {connectingFrom !== null && (
          <p className="connecting-hint" role="status">
            矢印の先にする EC2 インスタンスの「ここへつなぐ」を押してください。
            <button type="button" className="quiet" onClick={forget}>
              やめる
            </button>
          </p>
        )}
        {pendingArrow !== null && (
          <PortPicker
            fromLabel={labelOf(pendingArrow.from)}
            toLabel={labelOf(pendingArrow.to)}
            onChoose={choosePort}
            onCancel={forget}
          />
        )}
        {refusal !== null && (
          <p className="refusal" role="alert">
            <span>置けません：{refusal}</span>
            <button type="button" className="quiet" onClick={() => setRefusal(null)}>
              閉じる
            </button>
          </p>
        )}
        <ApplyProgressNotice
          progress={applyProgressOf(application.applied, configuration)}
          onRetry={application.retry}
        />
      </div>
      <div className="canvas-scroll">
        <div
          className="canvas"
          ref={canvas}
          style={{ minWidth: size.width, minHeight: size.height }}
        >
          {configuration.elements.length === 0 && drag === null && <AreaEmptyCanvas />}
          {frames.map((frame) => (
            <AreaFrame
              key={frame.id}
              frame={frame}
              status={statusOf(frame)}
              offset={offsetOf(frame.id)}
              dragHandlers={handlersFor({ action: "move", id: frame.id })}
              resizeHandlers={handlersFor({ action: "resize", id: frame.id })}
              onResize={(delta) => onChange(resizeFrameBy(configuration, frame.id, delta))}
              dropTarget={preview.targetId === frame.id}
              dragging={moving.has(frame.id)}
              refused={draggedId === frame.id && preview.refused}
              onPlaceHere={placeHereFor(frame)}
              onRename={(label) => onChange(renameElement(configuration, frame.id, label))}
              onRemove={() => {
                forget();
                onChange(removeElement(configuration, frame.id));
              }}
              onRoutesToInternetChange={(routes) =>
                onChange(setRoutesToInternet(configuration, frame.id, routes))
              }
            />
          ))}
          {shown.internet !== null && (
            <InternetMark
              internet={shown.internet}
              offset={offsetOf(INTERNET_MARK_ID)}
              dragHandlers={handlersFor({ action: "move", id: INTERNET_MARK_ID })}
              dragging={moving.has(INTERNET_MARK_ID)}
              refused={draggedId === INTERNET_MARK_ID && preview.refused}
              onRemove={() => {
                forget();
                onChange(removeInternet(configuration));
              }}
              {...connectActionsFor(INTERNET_MARK_ID)}
            />
          )}
          {instances.map((instance) => (
            <InstanceCard
              key={instance.id}
              instance={instance}
              status={statusOf(instance)}
              offset={offsetOf(instance.id)}
              dragHandlers={handlersFor({ action: "move", id: instance.id })}
              dragging={moving.has(instance.id)}
              refused={draggedId === instance.id && preview.refused}
              onRename={(label) => onChange(renameElement(configuration, instance.id, label))}
              onPublicIpChange={(publicIp) =>
                onChange(setPublicIp(configuration, instance.id, publicIp))
              }
              onRemove={() => {
                forget();
                onChange(removeElement(configuration, instance.id));
              }}
              {...connectActionsFor(instance.id)}
            />
          ))}
          <svg
            className="connection-layer"
            width={size.width}
            height={size.height}
            aria-hidden="true"
          >
            <ConnectionArrowMarker />
            {shown.connections.map((connection) => (
              <ConnectionStroke key={connection.id} boxOf={boxOf} connection={connection} />
            ))}
          </svg>
          {shown.connections.map((connection) => (
            <ConnectionLabel
              key={connection.id}
              boxOf={boxOf}
              connection={connection}
              configuration={shown}
              onRemove={() => onChange(removeConnection(configuration, connection.id))}
            />
          ))}
          {drag?.subject.action === "place" && (
            <div
              className="area-ghost"
              data-kind={drag.subject.kind}
              data-refused={preview.refused || undefined}
              aria-hidden="true"
              style={boxStyle(centeredAt(drag.pointer, sizeOf(drag.subject.kind)))}
            >
              {PALETTE_KIND_LABEL[drag.subject.kind]}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
