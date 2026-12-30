import { roles, removeTable, type Diagram, type Role } from "../../domain/reservation/model.ts";
import type { Point } from "../design/geometry.ts";

export const sources = { entry: "buyers", payment: "gateway" } as const;
export const titles = {
  entry: "Lambda（予約受付）",
  payment: "Lambda（決済通知）",
  buyers: "申込者 A・B",
  gateway: "決済サービス",
  table: "DynamoDB テーブル",
};
export type Placement = { positions: Record<string, Point>; names: Record<string, string> };
export const original: Placement = { positions: {}, names: {} };
export const tables = ["T1", "T2", "T3"] as const;
export type Part = Role | "table";
const defaults: Record<string, Point> = {
  buyers: { x: 18, y: 18 },
  gateway: { x: 320, y: 18 },
  entry: { x: 18, y: 186 },
  payment: { x: 320, y: 186 },
  T1: { x: 18, y: 410 },
  T2: { x: 320, y: 410 },
  T3: { x: 170, y: 604 },
};
export const nodesOf = (d: Diagram, layout: Placement) => {
  const nodes = [
    ...roles.map((role) => ({ id: sources[role], kind: sources[role] })),
    ...roles.filter((role) => d[role]).map((role) => ({ id: role, kind: role })),
    ...d.tables.map((id) => ({ id, kind: "table" as const })),
  ];
  return nodes.map(({ id, kind }) => ({
    id,
    kind,
    position: layout.positions[id] ?? defaults[id] ?? { x: 0, y: 0 },
    name:
      layout.names[id] ??
      (kind === "table"
        ? id
        : kind === "entry"
          ? "予約受付"
          : kind === "payment"
            ? "決済通知"
            : titles[kind]),
  }));
};
export type Card = ReturnType<typeof nodesOf>[number];
type Edge = { from: string; to: string; role: Role | "checkout"; input: boolean };
export function edgesOf(d: Diagram): Edge[] {
  const edges = roles.flatMap<Edge>((role) => {
    const node = d[role];
    if (!node) return [];
    return [
      ...(node.linked ? [{ from: sources[role], to: role, role, input: true }] : []),
      ...(node.table ? [{ from: role, to: node.table, role, input: false }] : []),
    ];
  });
  if (d.checkout) edges.push({ from: "buyers", to: "gateway", role: "checkout", input: false });
  return edges;
}
export function link(d: Diagram, from: string, to: string): Diagram | string {
  if (from === "buyers" && to === "gateway") {
    return d.checkout ? "すでに接続しています。" : { ...d, checkout: true };
  }
  for (const role of roles) {
    const n = d[role];
    if (!n) continue;
    if (from === sources[role] && to === role) {
      if (n.linked) return "すでに接続しています。";
      return { ...d, [role]: { ...n, linked: true } };
    }
    if (from === role && d.tables.some((id) => id === to)) {
      if (n.table === to) return "すでに接続しています。";
      if (n.table) return "保存先を変えるには、今の接続を外してください。";
      return { ...d, [role]: { ...n, table: to } };
    }
  }
  return "申込者から予約受付と決済サービスへ、決済サービスから決済通知へつなぎます。各Lambdaはテーブルにつなぎます。";
}
export function unlink(d: Diagram, edge: ReturnType<typeof edgesOf>[number]) {
  if (edge.role === "checkout") return { ...d, checkout: false };
  const node = d[edge.role];
  return node
    ? { ...d, [edge.role]: edge.input ? { ...node, linked: false } : { ...node, table: "" } }
    : d;
}
export function remove(d: Diagram, id: string): Diagram {
  if (id === "entry") return { ...d, entry: null, version: false };
  if (id === "payment")
    return { ...d, payment: null, identity: false, active: false, deadline: false };
  return removeTable(d, id);
}
