import type { Assessment } from "../assessment.ts";
import { paymentGap, other, type Trial } from "./model.ts";
export function assessReservation({ history, first, design }: Trial, extra: boolean): Assessment[] {
  const race = history.find((s) => s.action === "race");
  const conflict = history.some(
    (s) =>
      s.accepted.length > 1 ||
      s.accepted.some((b) => s.after.owner !== b) ||
      (s.accepted.length > 0 && s.before.state !== "free"),
  );
  const mismatch = history.some((s) => s.result === "missing");
  const replaced = history.some(
    (s) =>
      (s.before.state === "paid" &&
        (s.after.owner !== s.before.owner || s.after.state !== "paid")) ||
      (s.after.state === "paid" &&
        s.before.state !== "paid" &&
        (s.before.owner !== s.after.owner ||
          s.before.state !== "held" ||
          s.time >= s.before.expires)),
  );
  const paid = history.some(
    (s) =>
      s.action === "pay" &&
      s.after.state === "paid" &&
      s.after.reservation === s.before.reservation,
  );
  const disconnected = race?.accepted.length === 1 && !!paymentGap(design);
  const invalid = conflict || mismatch || replaced || disconnected;
  const items: Assessment[] = [
    {
      id: "single",
      title: "残り1個の予約",
      status: conflict ? "unmet" : race?.accepted.length === 1 ? "achieved" : "unobserved",
      reason: conflict
        ? "保存された予約は1件でも、申込者への応答と予約枠が一致しません。"
        : race
          ? "予約成功の応答を受けたのは" + race.accepted.join("・") + "です。"
          : "まだ申込がありません。",
      nextAction: conflict
        ? "2人とも「残り1個」と読み取ったため、後の予約が先の予約を上書きしました。予約受付での在庫更新の方法を見直してください。"
        : "2人の申込を試してください。",
    },
    {
      id: "purchase",
      title: "販売上限と購入確定",
      status: invalid ? "unmet" : paid ? "achieved" : "unobserved",
      reason: conflict
        ? "予約成功の応答を数えると販売上限を超えます。"
        : disconnected
          ? design.checkout
            ? "決済は始まりましたが、通知がLambdaに届きません。"
            : "予約はできましたが、決済を開始できません。"
          : mismatch
            ? "決済通知の接続先に予約がありません。"
            : replaced
              ? "有効な予約を持たない人の購入が確定しました。"
              : paid
                ? "予約した本人の購入が確定し、合計は100個です。"
                : "有効な予約の決済を確認していません。",
      nextAction: disconnected
        ? paymentGap(design)
        : invalid
          ? "接続先と更新条件を見直してください。"
          : "予約した人の決済成功を通知してください。",
    },
  ];
  if (extra) {
    const retry = history.find((s) => s.action === "resend");
    const expired = history.find((s) => s.action === "expire");
    const next = history.find((s) => s.action === "next");
    const late = history.find((s) => s.action === "late");
    const changed = history.some(
      (s) =>
        (s.action === "resend" || s.action === "duplicate") &&
        (s.before.reservation !== s.after.reservation ||
          s.before.expires !== s.after.expires ||
          s.before.state !== s.after.state ||
          s.before.revision !== s.after.revision),
    );
    const broken =
      invalid ||
      changed ||
      !!(expired && expired.after.state !== "free") ||
      !!(
        late &&
        (late.after.owner !== other(first) ||
          late.after.state !== "paid" ||
          !late.refunds.includes(first))
      );
    const done =
      retry &&
      expired &&
      next?.accepted.includes(other(first)) &&
      paid &&
      late?.before.state === "paid";
    items.push({
      id: "late",
      title: "再送・期限切れ・遅延通知",
      status: broken ? "unmet" : done ? "achieved" : "unobserved",
      reason: broken
        ? "予約または購入の記録を守れませんでした。"
        : done
          ? other(first) + "の購入を維持し、" + first + "の決済を返金要確認にしました。"
          : "再送から再割り当て後の遅延通知までをまだ確認できていません。",
      nextAction: broken
        ? "通知先と予約の照合条件を見直してください。"
        : "追加実験をまとめて試せます。",
    });
  }
  return items;
}

export function assessNotifications(boundary?: Trial, early?: Trial): Assessment[] {
  return [boundary, early].map((trial, i) => {
    const step = trial?.history.at(-1);
    const deadline = i === 0;
    const observed =
      trial &&
      step &&
      step.action === (deadline ? "boundary" : "early") &&
      step.result !== "missing";
    const ok =
      trial &&
      observed &&
      step.result === "rejected" &&
      step.refunds.includes(trial.first) &&
      (deadline
        ? step.after.state === "free"
        : step.after.state === "held" &&
          step.after.owner === other(trial.first) &&
          step.after.reservation === step.before.reservation);
    return {
      id: deadline ? "boundary" : "early",
      title: deadline ? "15秒ちょうどの決済通知" : "再予約後の18秒の決済通知",
      status: !observed ? "unobserved" : ok ? "achieved" : "unmet",
      reason: !observed
        ? "この時刻の通知はまだ確認できていません。"
        : ok
          ? (deadline ? "予約を解放しました。" : other(trial.first) + "の予約を維持しました。") +
            trial.first +
            "の決済は返金要確認です。"
          : deadline
            ? "15秒で期限が切れた予約の購入が確定しました。"
            : "前の人の通知で次の人の予約が上書きされました。",
      nextAction: !observed
        ? "追加実験をまとめて試してください。"
        : deadline
          ? "15秒ちょうどの通知で購入が確定しました。決済通知で期限をどう扱うか見直してください。"
          : "18秒の通知で次の人の予約が上書きされました。通知と予約の対応を見直してください。",
    };
  });
}
