import { z } from "zod";
import type { RunRecord } from "../../../domain/orders/runRecord.ts";

// メモなどの自由入力は記録せず、注文の照合に使う短い項目に絞る。
const shortValue = z
  .string()
  .regex(/^[\p{L}\p{N}_.-]{1,48}$/u)
  .optional()
  .catch(undefined);
const fields = z.object({
  orderId: shortValue,
  item: shortValue,
  quantity: z.int().nonnegative().optional().catch(undefined),
});

const preview = (payload: string): string => {
  try {
    const result = fields.safeParse(JSON.parse(payload));
    if (result.success) {
      const text = JSON.stringify(result.data);
      if (text !== "{}") return text;
    }
  } catch {
    // JSON 以外のメッセージも送受信できる。
  }
  return `${new TextEncoder().encode(payload).length} B`;
};

export const receivedSummary = (messages: readonly { payload: string }[]): string => {
  const first = messages[0];
  const sample = first ? ` ${preview(first.payload)}${messages.length > 1 ? " …" : ""}` : "";
  return `${messages.length}件${sample}`;
};

export const messageSummary = (record: RunRecord): string | undefined => {
  const target = record.target.label.replace(/\s+/g, " ").slice(0, 40);
  if (record.kind === "input") {
    const action = record.operation === "sendMessage" ? "SendMessage" : "Publish";
    return `${action} ${target} ${preview(record.payload)}`;
  }
  if (record.outcome.status !== "received") return undefined;
  return `ReceiveMessage ${target} ${receivedSummary(record.outcome.messages)}`;
};
