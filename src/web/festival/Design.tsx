import { useState } from "react";
import {
  initial,
  names,
  targets,
  linked,
  type NodeId,
  type Diagram,
} from "../../domain/festival.ts";
import { CanvasHeading } from "../design/CanvasHeading.tsx";
import { CanvasSurface } from "../design/CanvasSurface.tsx";
import { ArrowStroke } from "../design/ConnectionArrow.tsx";
import { ConnectButton, type ConnectActions } from "../design/ConnectButton.tsx";
import { PaletteItem } from "../design/PaletteItem.tsx";
import { RemoveButton } from "../design/RemoveButton.tsx";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";
import { useCardDrag } from "../design/useCardDrag.ts";
import { useCancelOnEscape } from "../design/useCancelOnEscape.ts";
import { connectingRoleOf } from "../design/connectingRole.ts";
import {
  canvasSizeOf,
  edgePointOf,
  centerOf,
  midpointOf,
  NODE_WIDTH,
  type Point,
} from "../design/geometry.ts";

const positions: Record<NodeId, Point> = {
  map: { x: 20, y: 20 },
  api: { x: 346, y: 20 },
  cf: { x: 20, y: 210 },
  gateway: { x: 346, y: 210 },
  s3: { x: 20, y: 400 },
  lambda: { x: 346, y: 400 },
  waf: { x: 672, y: 210 },
  dynamoDbTable: { x: 346, y: 590 },
};
const palette = ["cf", "waf", "gateway", "lambda", "s3", "dynamoDbTable"] as const;
function Card(
  props: ConnectActions & {
    id: NodeId;
    position: Point;
    move: (p: Point) => void;
    remove: () => void;
  },
) {
  const { id, position } = props;
  const drag = useCardDrag(position, props.move);
  const resource = id !== "api" && id !== "map";
  return (
    <article
      className="node-card"
      style={{ left: position.x, top: position.y, width: NODE_WIDTH, height: 104 }}
      aria-label={names[id]}
      data-node-id={id}
      data-connecting={props.connectingRole}
    >
      <div className="node-handle" {...drag}>
        {resource && <ServiceGlyph kind={id} sizePx={28} />}
        {names[id]}
      </div>
      <div className="node-actions">
        <ConnectButton {...props} />
        {resource && <RemoveButton label={names[id]} onRemove={props.remove} />}
      </div>
    </article>
  );
}

type Props = { d: Diagram; edit: (d: Diagram) => void; busy: boolean };
export function Settings({ d, edit, busy }: Props) {
  const toggle = (
    key:
      "mapCache" | "apiCache" | "onlyApi" | "block" | "policy" | "signed" | "restricted" | "grant",
    label: string,
  ) => (
    <label>
      <input type="checkbox" checked={d[key]} onChange={() => edit({ ...d, [key]: !d[key] })} />
      {label}
    </label>
  );
  return (
    <fieldset disabled={busy} className="festival-settings">
      <legend>配信とアクセス制限</legend>
      {d.nodes.includes("cf") && (
        <>
          {toggle("mapCache", "マップを60秒保存")}
          {linked(d, "cf", "lambda") && toggle("apiCache", "API の応答を60秒保存")}
        </>
      )}
      {d.nodes.includes("waf") && (
        <>
          <label>
            WAF の対象
            <select
              value={d.match}
              onChange={(e) => edit({ ...d, match: e.target.value === "A" ? "A" : "B" })}
            >
              <option value="A">A（192.0.2.10）</option>
              <option value="B">B（198.51.100.20）</option>
            </select>
          </label>
          {toggle("onlyApi", "/api/wait だけを対象にする")}
          {toggle("block", "WAF で拒否する（オフなら集計のみ）")}
        </>
      )}
      {linked(d, "cf", "lambda") && (
        <>
          {toggle("restricted", "関数 URL に IAM 認証を要求")}
          {toggle("signed", "OAC で常に署名")}
          {toggle("grant", "この CloudFront に関数の呼び出しを許可")}
        </>
      )}
      {d.nodes.includes("gateway") && toggle("policy", "REST API のポリシーで B を拒否")}
    </fieldset>
  );
}
export function Design({ d, edit, busy }: Props) {
  const [layout, setLayout] = useState(positions);
  const [source, setSource] = useState<NodeId | null>(null);
  const [message, setMessage] = useState("");
  function cancel() {
    setSource(null);
    setMessage("");
  }
  useCancelOnEscape(!!source || !!message, cancel);
  function change(next: Diagram) {
    cancel();
    edit(next);
  }
  function connect(from: NodeId, to: NodeId) {
    cancel();
    if (!targets[from].includes(to)) {
      setMessage(names[from] + " から " + names[to] + " へは接続できません。");
      return;
    }
    if (linked(d, from, to)) return;
    change({
      ...d,
      edges: [...d.edges.filter((e) => e.from !== from || from === "cf"), { from, to }],
    });
  }
  const lines = d.edges.map((edge) => {
    const box = (id: NodeId) => ({ ...layout[id], width: NODE_WIDTH, height: 104 });
    const a = box(edge.from),
      b = box(edge.to);
    const from = edgePointOf(a, centerOf(b)),
      to = edgePointOf(b, centerOf(a));
    return { edge, from, to, mid: midpointOf(from, to) };
  });
  return (
    <section
      aria-label="構成"
      id="challenge-design"
      tabIndex={-1}
      inert={busy}
      className="design-area"
    >
      <CanvasHeading
        nodes={d.nodes.length}
        connections={lines.length}
        resetDisabled={d === initial && layout === positions && !source && !message}
        onReset={() => {
          setLayout(positions);
          change(initial);
        }}
      />
      <div className="palette">
        {palette.map((id) => (
          <PaletteItem
            key={id}
            disabled={d.nodes.includes(id)}
            onAdd={(p) => {
              let point =
                p ??
                (id === "waf" && !d.nodes.includes("gateway") ? positions.gateway : positions[id]);
              if (!p)
                while (
                  d.nodes.some(
                    (n) =>
                      Math.abs(layout[n].x - point.x) < NODE_WIDTH + 8 &&
                      Math.abs(layout[n].y - point.y) < 118,
                  )
                )
                  point = { ...point, y: point.y + 190 };
              setLayout({ ...layout, [id]: point });
              change({ ...d, nodes: [...d.nodes, id] });
              if (!p)
                requestAnimationFrame(() =>
                  document
                    .querySelector('[data-node-id="' + id + '"]')
                    ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
                );
            }}
          >
            <ServiceGlyph kind={id} sizePx={24} />
            {names[id]}
          </PaletteItem>
        ))}
      </div>
      <div className="festival-help" role="status">
        {source
          ? names[source] +
            " の接続先：" +
            (targets[source].map((t) => names[t]).join("、") ||
              "なし。矢印の向きを確認してください。")
          : message || "AWS WAF を使う場合は、WAF から保護するサービスへ矢印を引きます。"}
        {(source || message) && (
          <button className="quiet" onClick={cancel}>
            キャンセル
          </button>
        )}
      </div>
      <CanvasSurface
        size={canvasSizeOf({ nodes: d.nodes.map((id) => ({ position: layout[id] })) })}
        strokes={lines.map(({ edge, from, to }) => (
          <ArrowStroke key={edge.from + edge.to} from={from} to={to} state="available" />
        ))}
      >
        {lines.map(({ edge, mid, from, to }) => (
          <div
            className="connection-label"
            data-from={edge.from}
            data-to={edge.to}
            key={edge.from + edge.to}
            style={{
              left: mid.x,
              top: mid.y,
              transform:
                Math.abs(from.x - to.x) > Math.abs(from.y - to.y)
                  ? "translate(-50%,10px)"
                  : "translate(12px,-50%)",
            }}
          >
            <RemoveButton
              label={names[edge.from] + " から " + names[edge.to] + " への接続"}
              onRemove={() => change({ ...d, edges: d.edges.filter((e) => e !== edge) })}
            />
          </div>
        ))}
        {d.nodes.map((id) => (
          <Card
            key={id}
            id={id}
            position={layout[id]}
            move={(p) =>
              setLayout({ ...layout, [id]: { x: Math.max(0, p.x), y: Math.max(0, p.y) } })
            }
            remove={() =>
              change({
                ...d,
                nodes: d.nodes.filter((n) => n !== id),
                edges: d.edges.filter((e) => e.from !== id && e.to !== id),
              })
            }
            connectingRole={connectingRoleOf(source, id)}
            onStartConnecting={() => {
              setMessage("");
              setSource(id);
            }}
            onConnectHere={() => source && connect(source, id)}
            onDropConnection={(target) => {
              const to = d.nodes.find((n) => n === target);
              if (to) connect(id, to);
            }}
          />
        ))}
      </CanvasSurface>
    </section>
  );
}
