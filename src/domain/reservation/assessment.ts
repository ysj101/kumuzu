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

export function assessReservation(sale: Sale, extended: boolean, ended = false): Assessment[] {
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
          ? `A、B の順で申込を受け付けました。\n${sale.method === "instant" ? "先着" : "抽選"}で ${holder} だけが決済待ちになりました（操作${allocationIndex + 1}）。`
          : "購入権の割り当てが条件に合いません。\n2人の申込を受け付けてから、1人だけに割り当ててください。先着の場合は A が対象です。"
        : "この実行では購入権の割り当てをまだ確認できていません。",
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
          ? `全${history.length}回の操作で、購入確定と確保中の合計は100個以内でした。\n${purchase} の購入が確定し、購入確定数は100個になりました。`
          : `これまでの${history.length}回の操作で、販売上限を超えた記録はありません。\n購入の確定はまだ確認できていません。`),
      nextAction: violation
        ? "履歴の不一致を確認し、新しい実行でやり直してください。"
        : purchase
          ? "在庫と購入者の記録を確認してください。"
          : count(previous, "決済待ち")
            ? "決済成功を実行してください。"
            : count(previous, "期限切れ") || count(previous, "決済失敗")
              ? "次の人に割り当て、決済成功を確認してください。"
              : history.length
                ? "購入権を割り当ててください。"
                : "A・B の申込を受け付けてください。",
    },
  ];
  if (!extended) return base;
  const sequence = ["apply", "allocate", "resend", "expire", "reassign", "success", "late"];
  const sequenceNames = [
    "受付",
    "割り当て",
    "再送",
    "15秒経過",
    "再割り当て",
    "決済成功",
    "30秒後の通知",
  ];
  const mismatch = history.findIndex((step, index) =>
    index < sequence.length ? step.action !== sequence[index] : step.action !== "resend",
  );
  const extendedFailure =
    violation ??
    (mismatch >= 0
      ? `操作${mismatch + 1}は期待する${sequenceNames[mismatch] ?? "再送"}と異なる順序です。`
      : ended && history.length < sequence.length
        ? "追加要件の指定手順を完了せずに実行を終了しました。"
        : undefined);
  const complete = history.length >= sequence.length && !extendedFailure;
  base.push({
    id: "reservation-delayed-payment",
    title: "追加要件：再送・期限切れ・再割り当て後の遅延通知",
    status: extendedFailure ? "unmet" : complete ? "achieved" : "unobserved",
    reason:
      extendedFailure ??
      (complete
        ? `${holder} が申込を再送しても、状態は変わりませんでした。\n15秒で期限が切れ、在庫が1個に戻りました。\n${purchase} の購入が確定したあと、30秒後の決済成功通知が届いても、購入者は ${purchase} のままです。\n${holder} は「返金要確認」です。`
        : `指定の順に、全${sequence.length}手順のうち${history.length}手順を確認しました。\n残りの操作を進めてください。`),
    nextAction: extendedFailure
      ? "同じ方式で再挑戦してください。\n申込を受け付け、購入権を割り当てます。\n同じ申込を再送し、15秒後に次の人に割り当てます。\n決済成功のあと、30秒後の通知を確認します。"
      : complete
        ? "前の判定を残して同じ方式で再挑戦し、結果を比較できます。"
        : [
            "A・B の申込を受け付けてください。",
            "購入権を割り当ててください。",
            "最初の決済待ちで同じ申込を再送してください。",
            "15秒経過で予約を期限切れにしてください。",
            "次の人に割り当ててください。",
            "次の人の決済成功を実行してください。",
            "最初の人の30秒後の成功通知を届けてください。",
          ][history.length],
  });
  return base;
}
