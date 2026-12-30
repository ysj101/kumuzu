import { useState } from "react";
import { initial, type Diagram } from "../../domain/reservation/model.ts";
import { CanvasHeading } from "../design/CanvasHeading.tsx";
import { CanvasSurface } from "../design/CanvasSurface.tsx";
import { ConnectButton, type ConnectActions } from "../design/ConnectButton.tsx";
import { ArrowStroke } from "../design/ConnectionArrow.tsx";
import { NameField } from "../design/NameField.tsx";
import { PaletteItem } from "../design/PaletteItem.tsx";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";
import { useCardDrag } from "../design/useCardDrag.ts";
import { useCancelOnEscape } from "../design/useCancelOnEscape.ts";
import { connectingRoleOf } from "../design/connectingRole.ts";
import {
  centerOf,
  edgePointOf,
  midpointOf,
  canvasSizeOf,
  NODE_WIDTH,
  type Point,
} from "../design/geometry.ts";
import {
  original,
  nodesOf,
  edgesOf,
  link,
  unlink,
  remove,
  tables,
  titles,
  type Card,
  type Part,
  type Placement,
} from "./canvas.ts";

type Props = {
  value: Diagram;
  layout: Placement;
  busy: boolean;
  onChange: (value: Diagram, layout: Placement) => void;
  onLayout: (layout: Placement) => void;
};
const icon = (part: Part) => (part === "table" ? "dynamoDbTable" : "lambda");
const cardHeight = (node: Card) => (node.kind === "buyers" || node.kind === "gateway" ? 94 : 140);
function Resource(
  props: ConnectActions & {
    node: Card;
    move: (p: Point) => void;
    rename: (name: string) => void;
    remove: () => void;
  },
) {
  const { node } = props;
  const { id, kind, name, position } = node;
  const local = kind === "buyers" || kind === "gateway";
  const drag = useCardDrag(position, props.move);
  return (
    <article
      id={"sale-" + id}
      className="node-card"
      style={{ left: position.x, top: position.y, width: NODE_WIDTH, minHeight: cardHeight(node) }}
      data-node-id={id}
      data-connecting={props.connectingRole}
      aria-label={local ? name : titles[kind] + " " + name}
    >
      <div className="node-handle" {...drag}>
        {!local && <ServiceGlyph kind={icon(kind)} sizePx={28} />}
        {titles[kind]}
      </div>
      {!local && <NameField key={name} label={name} onRename={props.rename} />}
      <div className="node-actions">
        <ConnectButton {...props} />
        {!local && <RemoveButton label={name} onRemove={props.remove} />}
      </div>
    </article>
  );
}
export function Design({ value: d, layout, busy, onChange, onLayout }: Props) {
  const [source, setSource] = useState<string | null>(null);
  const [error, setError] = useState("");
  const cancel = () => {
    setSource(null);
    setError("");
  };
  useCancelOnEscape(!!source || !!error, cancel);
  const nodes = nodesOf(d, layout);
  const edges = edgesOf(d);
  const nextTable = tables.find((t) => !d.tables.includes(t));
  const lines = edges.flatMap((edge) => {
    const a = nodes.find((n) => n.id === edge.from);
    const b = nodes.find((n) => n.id === edge.to);
    if (!a || !b) return [];
    const bounds = (card: Card) => ({
      ...card.position,
      width: NODE_WIDTH,
      height: cardHeight(card),
    });
    const from = edgePointOf(bounds(a), centerOf(bounds(b)));
    const to = edgePointOf(bounds(b), centerOf(bounds(a)));
    return [
      {
        edge,
        from,
        to,
        mid: midpointOf(from, to),
        label: a.name + " から " + b.name + " への接続",
      },
    ];
  });
  const edit = (next: Diagram, placement = layout) => {
    cancel();
    onChange(next, placement);
  };
  function add(part: Part, point?: Point) {
    const id = part === "table" ? nextTable : part;
    if (!id) return;
    const next =
      part === "table" && nextTable
        ? { ...d, tables: [...d.tables, nextTable] }
        : { ...d, [part]: { linked: false, table: "" } };
    // ドラッグしたカードが自動配置先にあるときは空いた行を使う。
    const placed = nodesOf(next, layout).find((n) => n.id === id);
    if (!placed) return;
    let position = point ?? placed.position;
    if (!point) {
      while (
        nodes.some(
          (n) =>
            Math.abs(n.position.x - position.x) < NODE_WIDTH + 12 &&
            Math.abs(n.position.y - position.y) < 160,
        )
      ) {
        position = { ...position, y: position.y + 198 };
      }
    }
    edit(next, { ...layout, positions: { ...layout.positions, [id]: position } });
    if (!point)
      requestAnimationFrame(() =>
        document
          .getElementById("sale-" + id)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
  }
  function connect(from: string | null, to: string) {
    if (!from) return;
    const next = link(d, from, to);
    if (typeof next === "string") {
      setSource(null);
      setError(next);
    } else edit(next);
  }
  return (
    <section
      className="design-area"
      aria-label="構成"
      id="challenge-design"
      tabIndex={-1}
      inert={busy}
    >
      <CanvasHeading
        nodes={nodes.length}
        connections={edges.length}
        resetDisabled={
          nodes.length === 2 && !Object.keys(layout.positions).length && !source && !error
        }
        onReset={() => edit(initial, original)}
      />
      <div className="palette">
        {(["entry", "payment", "table"] as const).map((part) => (
          <PaletteItem
            key={part}
            disabled={part === "table" ? !nextTable : !!d[part]}
            onAdd={(p) => add(part, p)}
          >
            <ServiceGlyph kind={icon(part)} sizePx={24} />
            {titles[part]}
          </PaletteItem>
        ))}
      </div>
      <div className="sale-settings">
        {source || error ? (
          <div className="sale-feedback" role={error ? "alert" : "status"}>
            {error || "接続先のカードを選んでください。"}{" "}
            <button type="button" className="quiet" onClick={cancel}>
              {error ? "閉じる" : "キャンセル"}
            </button>
          </div>
        ) : (
          <>
            {d.entry && (
              <fieldset>
                <legend>予約受付の書き込み条件</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={d.version}
                    onChange={() => edit({ ...d, version: !d.version })}
                  />
                  読み取った版と一致する
                </label>
              </fieldset>
            )}
            {d.payment && (
              <fieldset>
                <legend>決済通知の書き込み条件</legend>
                {(["identity", "active", "deadline"] as const).map((key, i) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={d[key]}
                      onChange={() => edit({ ...d, [key]: !d[key] })}
                    />
                    {["通知と予約のIDが一致する", "予約中である", "予約期限より前である"][i]}
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
      </div>
      <CanvasSurface
        size={canvasSizeOf({ nodes })}
        strokes={lines.map((l) => (
          <ArrowStroke
            key={l.edge.from + "-" + l.edge.to}
            from={l.from}
            to={l.to}
            state="available"
          />
        ))}
      >
        {lines.map(({ edge, mid, label }) => (
          <div
            className="connection-label sale-link"
            key={edge.from + "-" + edge.to}
            data-from={edge.from}
            data-to={edge.to}
            style={{ left: mid.x, top: mid.y }}
          >
            <RemoveButton label={label} onRemove={() => edit(unlink(d, edge))} />
          </div>
        ))}
        {nodes.map((node) => {
          const { id } = node;
          return (
            <Resource
              key={id}
              node={node}
              connectingRole={connectingRoleOf(source, id)}
              onStartConnecting={() => {
                setError("");
                setSource(id);
              }}
              onConnectHere={() => connect(source, id)}
              onDropConnection={(target) => connect(id, target)}
              move={(p) =>
                onLayout({
                  ...layout,
                  positions: {
                    ...layout.positions,
                    [id]: { x: Math.max(0, p.x), y: Math.max(0, p.y) },
                  },
                })
              }
              rename={(value) =>
                onLayout({ ...layout, names: { ...layout.names, [id]: value.trim() || node.name } })
              }
              remove={() => {
                const without = <T,>(entries: Record<string, T>) =>
                  Object.fromEntries(Object.entries(entries).filter(([key]) => key !== id));
                const positions = without(layout.positions),
                  names = without(layout.names);
                edit(remove(d, id), { positions, names });
              }}
            />
          );
        })}
      </CanvasSurface>
    </section>
  );
}
