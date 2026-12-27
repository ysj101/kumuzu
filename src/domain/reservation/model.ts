import { z } from "zod";
export const buyer = z.enum(["A", "B"]);
export type Buyer = z.infer<typeof buyer>;
export const slot = z.object({
  owner: z.enum(["A", "B", "-"]),
  revision: z.number(),
  state: z.enum(["free", "held", "paid"]),
  expires: z.number(),
  reservation: z.string(),
});
export type Slot = z.infer<typeof slot>;
export const empty: Slot = { owner: "-", revision: 0, state: "free", expires: 0, reservation: "-" };
export const guards = z.object({
  version: z.boolean(),
  identity: z.boolean(),
  active: z.boolean(),
  deadline: z.boolean(),
});
export type Guards = z.infer<typeof guards>;
export const unguarded: Guards = {
  version: false,
  identity: false,
  active: false,
  deadline: false,
};
export const reserve = (before: Slot, owner: Buyer, time: number): Slot => ({
  owner,
  state: "held",
  expires: time + 15,
  revision: before.revision + 1,
  reservation: owner + "-" + time,
});
export const apiPath = "/api/reservation";
export const roles = ["entry", "payment"] as const;
export type Role = (typeof roles)[number];
const node = z.object({ linked: z.boolean(), table: z.string() });
export const diagram = guards.extend({
  entry: node.nullable(),
  payment: node.nullable(),
  tables: z.array(z.enum(["T1", "T2", "T3"])).max(3),
});
export type Diagram = z.infer<typeof diagram>;
export const initial: Diagram = { ...unguarded, entry: null, payment: null, tables: [] };
export function missing(d: Diagram) {
  for (const role of roles) {
    const label = role === "entry" ? "予約受付" : "決済通知";
    const n = d[role];
    if (!n) return label + "のLambdaを置いてください。";
    if (!n.linked) return label + "のLambdaに入力をつないでください。";
    if (!d.tables.some((t) => t === n.table))
      return label + "のLambdaからDynamoDBにつないでください。";
  }
  return "";
}
export function removeTable(d: Diagram, id: string): Diagram {
  const next = { ...d, tables: d.tables.filter((t) => t !== id) };
  for (const role of roles) {
    const n = d[role];
    if (n?.table === id) next[role] = { ...n, table: "" };
  }
  return next;
}
