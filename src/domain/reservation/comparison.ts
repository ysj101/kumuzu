import type { Assessment } from "../assessment.ts";
import type { Action, Step, Trial } from "./model.ts";
import { other } from "./model.ts";

type Condition = "version" | "identity" | "deadline";
type Experiment = {
  key: Condition;
  title: string;
  event: Action;
  observed: (trial: Trial, step: Step) => boolean;
  effect: string;
  instruction: string;
};

const experiments: Experiment[] = [
  {
    key: "version",
    title: "受付での版の照合",
    event: "race",
    observed: ({ first, design }, s) =>
      s.after.state === "held" &&
      (design.version
        ? s.accepted.length === 1 && s.accepted[0] === first && s.after.owner === first
        : s.accepted.length === 2 && s.after.owner === other(first)),
    effect:
      "版を照合すると、予約成功の応答が2人から1人に減りました。保存された予約はどちらも1件です。",
    instruction: "受付の版の照合だけを切り替えて、同じ順で2人の申込を試してください。",
  },
  {
    key: "identity",
    title: "予約が別の人に移った後の通知",
    event: "early",
    observed: ({ first, design }, s) =>
      s.before.owner === other(first) &&
      s.before.state === "held" &&
      (design.identity
        ? s.result === "rejected" &&
          s.after.reservation === s.before.reservation &&
          s.after.state === "held" &&
          s.refunds.includes(first)
        : s.after.owner === first && s.after.state === "paid"),
    effect:
      "18秒時点では次の人の予約も期限内です。予約IDを照合すると、先の人の通知で購入が確定せず、次の人の予約が残りました。",
    instruction: "予約IDの照合だけを変えて、次の人が予約した後に18秒時点の通知を試してください。",
  },
  {
    key: "deadline",
    title: "期限ちょうどの通知",
    event: "boundary",
    observed: ({ first, design }, s) =>
      s.before.owner === first &&
      s.before.expires === s.time &&
      (design.deadline
        ? s.result === "rejected" && s.after.state === "free" && s.refunds.includes(first)
        : s.after.owner === first && s.after.state === "paid"),
    effect:
      "15秒時点では予約IDも状態も一致します。期限を照合すると購入は確定せず、予約枠が空きました。",
    instruction: "期限の照合だけを変えて、予約を解放する前に15秒ちょうどの通知を試してください。",
  },
];

// 比較対象の操作より後の手順は問わない。入力順、接続先、他の照合条件は固定する。
export function compareTrials(trials: Trial[], extra: boolean): Assessment[] {
  return experiments
    .slice(0, extra ? 3 : 1)
    .map(({ key, title, event, observed, effect, instruction }) => {
      const seen = new Map<string, boolean>();
      for (const trial of trials) {
        const { design: d, first, history } = trial;
        const index = history.findIndex((s) => s.action === event);
        const step = history[index];
        if (!step || step.result === "missing" || !observed(trial, step)) continue;
        const signature = JSON.stringify([
          first,
          d.entry?.table,
          d.checkout,
          d.payment?.linked,
          d.payment?.table,
          key === "version" ? null : d.version,
          key === "identity" ? null : d.identity,
          d.active,
          key === "deadline" ? null : d.deadline,
          history.slice(0, index + 1).map((s) => [s.action, s.time]),
        ]);
        if (seen.get(signature) === !d[key])
          return { id: key, title, status: "achieved", reason: effect };
        seen.set(signature, d[key]);
      }
      return { id: key, title, status: "unobserved", reason: instruction, nextAction: instruction };
    });
}
