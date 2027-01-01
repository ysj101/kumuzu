import { type DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  type Trial,
  type Action,
  type Step,
  type Slot,
  empty,
  reserve,
  other,
  unguarded,
} from "../../domain/reservation/model.ts";
import { inventory } from "./store.ts";
export async function simulate(db: DynamoDBClient, run: Trial, action: Action): Promise<Step> {
  const { design: d, first, history } = run;
  if (!d.entry || !d.payment) throw Error("未接続");
  const before = history.at(-1)?.after ?? empty;
  // 同じ記録への並行操作が互いの観測を汚さないよう、確定した直前の状態を複製して試す。
  const trial = run.id + "/" + crypto.randomUUID();
  const table = d.entry.table;
  const store = inventory(db, trial, table);
  await store.write(before);
  const read = async (): Promise<Slot> => {
    const saved = await store.read();
    if (!saved) throw Error("予約枠がありません");
    return saved;
  };
  const result: Step = {
    before,
    after: before,
    action,
    time: 0,
    table,
    notes: [],
    accepted: [],
    refunds: [...(history.at(-1)?.refunds ?? [])],
    result: "ok",
  };
  if (action === "race") {
    const order: (typeof first)[] = [first, other(first)];
    const reads = await Promise.all(
      order.map(async (owner) => ({ owner, snapshot: await read() })),
    );
    result.writes = [];
    for (const { owner, snapshot } of reads) {
      const ok = await store.write(reserve(snapshot, owner, 0), {
        before: snapshot,
        guards: { ...unguarded, version: d.version },
        now: 0,
      });
      const saved = await read();
      result.writes.push({ buyer: owner, read: snapshot.revision, saved, ok });
      if (ok) result.accepted.push(owner);
      result.notes.push(
        owner +
          "-01 がバージョン番号" +
          snapshot.revision +
          "を読み取り → " +
          (ok ? "予約成功" : "条件不一致で予約できず") +
          "（保存後は" +
          saved.owner +
          "、バージョン番号" +
          saved.revision +
          "）",
      );
    }
  } else {
    const second = other(first);
    const reassigned = history.some((s) => s.action === "next");
    const revision = before.revision + 1;
    const note = (text: string) => result.notes.push(text);
    switch (action) {
      case "resend":
        result.time = 5;
        note(first + "-01 は受付済み。予約IDと期限を維持");
        result.result = "repeat";
        break;
      case "expire":
      case "fail":
        result.time = action === "expire" ? before.expires : 10;
        if (action === "fail") {
          result.table = d.payment.table;
          result.paymentId = "pay-" + before.reservation;
        }
        if (result.table !== table) {
          await inventory(db, trial, result.table).read();
          result.result = "missing";
          note("通知先に予約がありません");
          break;
        }
        await store.write({ ...empty, revision });
        note(before.owner + "の予約を解放");
        break;
      case "next":
        result.time = 16;
        if (before.state !== "free") {
          result.result = "rejected";
          note("空きがありません");
          break;
        }
        if (
          await store.write(reserve(before, second, 16), {
            before,
            guards: { ...unguarded, version: d.version },
            now: 16,
          })
        ) {
          result.accepted.push(second);
          note(second + "の予約成功");
        } else {
          result.result = "rejected";
          note("条件不一致");
        }
        break;
      case "duplicate": {
        result.table = d.payment.table;
        result.time = history.at(-1)?.time ?? 0;
        result.result = "repeat";
        const prior = history.at(-1)?.paymentId;
        if (prior) result.paymentId = prior;
        note("処理済みの決済IDのため変更なし");
        break;
      }
      default: {
        const start = history.find(
          (s) => s.action === (action === "pay" && reassigned ? "next" : "race"),
        );
        if (!start?.startedPaymentId || !d.payment.linked)
          throw Error("決済通知の経路がありません");
        const target = start.after;
        if (target.owner === "-" || target.state !== "held")
          throw Error("決済対象の予約がありません");
        const now =
          action === "pay"
            ? reassigned
              ? 20
              : 10
            : action === "early"
              ? 18
              : action === "boundary"
                ? 15
                : 30;
        result.time = now;
        result.table = d.payment.table;
        const dest = inventory(db, trial, result.table);
        const current = await dest.read();
        const paymentId = start.startedPaymentId;
        result.paymentId = paymentId;
        note(paymentId + " の成功通知");
        if (!current) {
          result.result = "missing";
          note("通知先に予約がありません");
          break;
        }
        const ok = await dest.write(
          { ...target, revision, state: "paid" },
          { before: target, guards: { ...d, version: false }, now },
        );
        if (ok) note(target.owner + "の購入を確定");
        else {
          result.result = "rejected";
          note("条件不一致で更新を拒否");
          if (now >= target.expires || target.reservation !== current.reservation) {
            if (!result.refunds.includes(target.owner)) result.refunds.push(target.owner);
            note(paymentId + " は返金要確認");
            if (action === "boundary") {
              await dest.write({ ...empty, revision });
              note("期限が切れた予約を解放");
            }
          }
        }
      }
    }
  }
  result.after = await read();
  if (d.checkout && result.accepted.length === 1 && result.after.state === "held") {
    result.startedPaymentId = "pay-" + result.after.reservation;
  }
  return result;
}
