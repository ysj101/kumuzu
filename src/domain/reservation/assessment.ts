import type { Assessment } from "../assessment.ts";
import type { Buyer, Sale, Snapshot } from "./sale.ts";

const buyers = ["A", "B"] as const;
const initial: Snapshot = { A: "未申込", B: "未申込" };
const same = (a: Snapshot, b: Snapshot) => buyers.every((buyer) => a[buyer] === b[buyer]);
const count = (state: Snapshot, status: Snapshot[Buyer]) =>
  buyers.filter((buyer) => state[buyer] === status).length;

// 操作の説明文ではなく、各操作の前後の2人の状態を照合する。
function validTransition(
  previous: Snapshot,
  step: Sale["history"][number],
  method: Sale["method"],
) {
  const expected = { A: previous.A, B: previous.B };
  const holder = buyers.find((b) => previous[b] === "決済待ち");
  const waiting = buyers.find((b) => previous[b] === "受付済み");
  const expired = buyers.find((b) => previous[b] === "期限切れ");
  switch (step.action) {
    case "apply":
      if (!same(previous, initial)) return false;
      expected.A = expected.B = "受付済み";
      break;
    case "allocate": {
      if (count(previous, "受付済み") !== 2) return false;
      const winner = buyers.find((b) => step[b] === "決済待ち");
      if (!winner || (method === "instant" && winner !== "A")) return false;
      expected[winner] = "決済待ち";
      break;
    }
    case "resend":
      if (same(previous, initial) || count(previous, "受付済み") === 2) return false;
      break;
    case "success":
    case "failure":
    case "expire":
      if (!holder) return false;
      expected[holder] =
        step.action === "success"
          ? "購入確定"
          : step.action === "failure"
            ? "決済失敗"
            : "期限切れ";
      if (step.action === "success" && waiting) expected[waiting] = "売り切れ";
      break;
    case "reassign":
      if (
        !waiting ||
        count(previous, "受付済み") === 2 ||
        count(previous, "購入確定") + count(previous, "決済待ち") !== 0
      )
        return false;
      expected[waiting] = "決済待ち";
      break;
    case "late":
      if (!expired) return false;
      expected[expired] = "返金要確認";
      break;
  }
  return same(expected, step);
}

export function assessReservation(sale: Sale, ended = false): Assessment[] {
  const { history } = sale;
  let previous = initial;
  let violation: string | undefined;
  for (const [index, step] of history.entries()) {
    const total = 99 + count(step, "購入確定") + count(step, "決済待ち");
    if (total > 100) {
      violation ??= `操作${index + 1}で確定数と確保中の合計が${total}個（上限100個）。`;
    } else if (!validTransition(previous, step, sale.method)) {
      violation ??= `操作${index + 1}で購入権と2人の状態が一致しません。`;
    }
    previous = step;
  }
  const allocationIndex = history.findIndex((step) => step.action === "allocate");
  const allocation = history[allocationIndex];
  const accepted = history[allocationIndex - 1];
  const holder = allocation && buyers.find((b) => allocation[b] === "決済待ち");
  const allocationValid =
    allocation &&
    accepted?.action === "apply" &&
    validTransition(initial, accepted, sale.method) &&
    validTransition(accepted, allocation, sale.method);
  const purchase = buyers.find((b) => previous[b] === "購入確定");
  if (ended && !purchase) violation ??= "購入確定なしで実行を終了しました（確定99個）。";
  const base: Assessment[] = [
    {
      id: "reservation-allocation",
      title: "基本要件：残り1個の購入権",
      status: allocation ? (allocationValid ? "achieved" : "unmet") : "unobserved",
      reason: allocation
        ? allocationValid
          ? `A → B の順に両者を受付後、${sale.method === "instant" ? "先着" : "抽選"}で${holder}だけが決済待ち（操作${allocationIndex + 1}）。`
          : "両者の受付後に1人だけへ割り当てる条件、または先着Aの条件と不一致です。"
        : "この実行では購入権の割り当てをまだ観測していません。",
      nextAction:
        allocation && !allocationValid
          ? "新しい実行で受付からやり直してください。"
          : !allocation
            ? history.length
              ? "購入権を割り当ててください。"
              : "A・B の申込を受け付けてください。"
            : "購入権を持つ人の決済成功を確認してください。",
    },
    {
      id: "reservation-capacity",
      title: "基本要件：販売上限と購入確定",
      status: violation ? "unmet" : purchase && allocationValid ? "achieved" : "unobserved",
      reason:
        violation ??
        (purchase && allocationValid
          ? `全${history.length}操作で確定数＋確保中は100個以下。購入権を持つ${purchase}が購入確定、確定100個。`
          : `全${history.length}操作で上限超過は未観測ですが、購入確定はまだ確認できません。`),
      nextAction: violation
        ? "履歴の不一致を確認し、新しい実行でやり直してください。"
        : purchase
          ? "追加要件では再送・期限切れ・遅延通知も確認してください。"
          : count(previous, "決済待ち")
            ? "決済成功を実行してください。"
            : count(previous, "期限切れ") || count(previous, "決済失敗")
              ? "次の人に割り当て、決済成功を確認してください。"
              : history.length
                ? "購入権を割り当ててください。"
                : "A・B の申込を受け付けてください。",
    },
  ];
  return base;
}
