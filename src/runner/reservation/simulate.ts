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
  // 同じ版への並行操作が互いの観測を汚さないよう、確定した直前の状態を複製して試す。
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
    const order = [first, other(first)];
    const reads = await Promise.all(
      order.map(async (owner) => ({ owner, snapshot: await read() })),
    );
    for (const { owner, snapshot } of reads) {
      const ok = await store.write(reserve(snapshot, owner, 0), {
        before: snapshot,
        guards: { ...unguarded, version: d.version },
        now: 0,
      });
      const saved = await read();
      if (ok) result.accepted.push(owner);
      result.notes.push(
        owner +
          "-01 が版" +
          snapshot.revision +
          "を読み取り → " +
          (ok ? "予約成功" : "条件不一致で予約できず") +
          "（保存後は" +
          saved.owner +
          "、版" +
          saved.revision +
          "）",
      );
    }
  } else {
    throw Error("未対応");
  }
  result.after = await read();
  return result;
}
