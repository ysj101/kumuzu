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
export const reserve = (before: Slot, owner: Buyer, time: number): Slot & { owner: Buyer } => ({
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
  checkout: z.boolean(),
  entry: node.nullable(),
  payment: node.nullable(),
  tables: z.array(z.enum(["T1", "T2", "T3"])).max(3),
});
export type Diagram = z.infer<typeof diagram>;
export const initial: Diagram = {
  ...unguarded,
  checkout: false,
  entry: null,
  payment: null,
  tables: [],
};
export function missing(d: Diagram) {
  for (const role of roles) {
    const label = role === "entry" ? "予約受付" : "決済通知";
    const n = d[role];
    if (!n) return label + "のLambdaを置いてください。";
    if (role === "entry" && !n.linked) return "申込者から予約受付のLambdaへつないでください。";
    if (!d.tables.some((t) => t === n.table))
      return label + "のLambdaからDynamoDBにつないでください。";
  }
  return "";
}
export function paymentGap(d: Diagram) {
  if (!d.checkout) return "申込者から決済サービスへつないでください。";
  if (!d.payment?.linked) return "決済サービスから決済通知のLambdaへつないでください。";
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
export const actions = {
  race: "2人で残り1個に申し込む",
  pay: "決済成功を通知",
  resend: "同じ申込を再送",
  fail: "決済失敗を通知",
  expire: "15秒で予約を解放",
  boundary: "15秒ちょうどに成功を通知",
  next: "次の人が予約",
  early: "先の人の成功を通知",
  late: "30秒後に先の人の成功を通知",
  duplicate: "同じ決済通知を再送",
};
const action = z.enum(actionsKeys());
function actionsKeys() {
  return Object.keys(actions).filter((k): k is keyof typeof actions => Object.hasOwn(actions, k));
}
export type Action = keyof typeof actions;
export const command = z.object({
  id: z.uuid(),
  design: diagram.refine((d) => !missing(d)),
  first: buyer,
  version: z.number().int().min(0).max(12),
  action,
});
export const step = z.object({
  action,
  time: z.number(),
  before: slot,
  after: slot,
  table: z.string(),
  accepted: z.array(buyer),
  notes: z.array(z.string()),
  writes: z.array(z.object({ buyer, read: z.number(), saved: slot, ok: z.boolean() })).optional(),
  startedPaymentId: z.string().optional(),
  paymentId: z.string().optional(),
  refunds: z.array(buyer),
  result: z.enum(["ok", "rejected", "missing", "repeat"]),
});
export type Step = z.infer<typeof step>;
export const recordSchema = z.object({
  id: z.uuid(),
  design: diagram,
  first: buyer,
  history: z.array(step),
});
export type Trial = z.infer<typeof recordSchema>;
export const other = (first: Buyer) => (first === "A" ? "B" : "A");
export function choices(history: Step[], design: Diagram): Action[] {
  const available = nextActions(history);
  if (!paymentGap(design)) return available;
  return available.filter((a) => a === "race" || a === "resend" || a === "expire" || a === "next");
}
function nextActions(history: Step[]): Action[] {
  const last = history.at(-1);
  if (!last) return ["race"];
  switch (last.action) {
    case "race":
    case "resend":
      return last.action === "race" && last.accepted.length !== 1
        ? []
        : last.action === "race"
          ? ["pay", "resend", "expire", "fail", "boundary"]
          : ["pay", "expire", "fail", "boundary"];
    case "expire":
    case "fail":
      return last.after.state === "free" ? ["next"] : [];
    case "next":
      return last.accepted.length === 1 ? ["pay", "early"] : [];
    case "early":
      return last.after.state === "held" ? ["pay"] : [];
    case "pay":
      if (last.result === "missing") return [];
      return history.some((s) => s.action === "next") && !history.some((s) => s.action === "early")
        ? ["late", "duplicate"]
        : ["duplicate"];
    case "late":
    case "boundary":
      return ["duplicate"];
    default:
      return [];
  }
}
