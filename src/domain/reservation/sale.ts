import { z } from "zod";

export const buyers = ["A", "B"] as const;
export type Buyer = (typeof buyers)[number];
export const methods = { instant: "即時確保", draw: "締切後に抽選" };
const method = z.enum(["instant", "draw"]);
export type Method = z.infer<typeof method>;
export const actions = {
  apply: "A・B の申込を受付",
  allocate: "購入権を割り当てる",
  resend: "同じ申込を再送",
  success: "決済成功",
  failure: "決済失敗",
  expire: "15秒経過・予約期限切れ",
  late: "30秒後に成功通知",
  reassign: "次の人に割り当てる",
};
const action = z.enum([
  "apply",
  "allocate",
  "resend",
  "success",
  "failure",
  "expire",
  "late",
  "reassign",
]);
export type Action = keyof typeof actions;
const status = z.enum([
  "未申込",
  "受付済み",
  "決済待ち",
  "購入確定",
  "期限切れ",
  "決済失敗",
  "返金要確認",
  "売り切れ",
]);
const snapshot = z.object({ A: status, B: status });
export type Snapshot = z.infer<typeof snapshot>;
export const initial: Snapshot = { A: "未申込", B: "未申込" };
export const saleSchema = z.object({
  method,
  history: z.array(snapshot.extend({ action, note: z.string() })),
});
export type Sale = z.infer<typeof saleSchema>;
export const commandSchema = z.object({
  id: z.uuid(),
  method,
  version: z.int().nonnegative(),
  action,
});
export const apiPath = "/api/reservation";
export function stock(state: Snapshot) {
  const confirmed = 99 + buyers.filter((b) => state[b] === "購入確定").length;
  const held = buyers.filter((b) => state[b] === "決済待ち").length;
  return { confirmed, held, available: 100 - confirmed - held };
}

export function options(state: Snapshot & { action?: Action }): Action[] {
  if (state.A === "未申込") return ["apply"];
  if (buyers.every((b) => state[b] === "受付済み")) return ["allocate"];
  const available: Action[] = state.action === "resend" ? [] : ["resend"];
  if (stock(state).held) available.push("success", "failure", "expire");
  if (buyers.some((b) => state[b] === "期限切れ")) available.push("late");
  if (stock(state).available && buyers.some((b) => state[b] === "受付済み"))
    available.push("reassign");
  return available;
}

// 即時確保は A → B の到着順。抽選の乱数は外から渡し、同じ事例を試験でも再現する。
export function advance(sale: Sale, event: Action, winner: Buyer): Sale {
  const last = sale.history.at(-1) ?? initial;
  if (!options(last).includes(event)) throw new Error("現在の在庫では操作できません");
  const next: Snapshot = { A: last.A, B: last.B };
  const holder = buyers.find((b) => last[b] === "決済待ち");
  const waiting = buyers.find((b) => last[b] === "受付済み");
  const expired = buyers.find((b) => last[b] === "期限切れ");
  let note = "";
  switch (event) {
    case "apply":
      next.A = next.B = "受付済み";
      note = "A-01 → B-01 の順で受付。購入は未確定";
      break;
    case "allocate": {
      const buyer = sale.method === "instant" ? "A" : winner;
      next[buyer] = "決済待ち";
      note =
        (sale.method === "instant" ? "先に届いた" : "抽選で選ばれた") +
        buyer +
        " が最後の1個を確保";
      break;
    }
    case "resend":
      note = "A-01・B-01 は受付済み。新しい予約や決済は作らない";
      break;
    case "success":
    case "failure":
    case "expire":
      if (!holder) throw new Error("予約がありません");
      next[holder] =
        event === "success" ? "購入確定" : event === "failure" ? "決済失敗" : "期限切れ";
      if (event === "success" && waiting) next[waiting] = "売り切れ";
      note =
        holder +
        " の" +
        next[holder] +
        (event === "success"
          ? ""
          : event === "expire"
            ? "。応答不明のまま在庫を戻す"
            : "。在庫を戻す");
      break;
    case "reassign":
      if (!waiting) throw new Error("待機者がいません");
      next[waiting] = "決済待ち";
      note = waiting + " に購入権を移す";
      break;
    case "late":
      if (!expired) throw new Error("期限切れの予約がありません");
      next[expired] = "返金要確認";
      note = expired + " の期限後の成功通知。販売を確定せず返金を確認";
      break;
  }
  return { ...sale, history: [...sale.history, { ...next, action: event, note }] };
}
