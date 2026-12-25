import type { InputRecord } from "../../domain/orders/runRecord.ts";
import { hasOrderId } from "../../domain/orders/assessment.ts";

export function deliveryStage(input: InputRecord | undefined, resumedId: string | null) {
  if (
    !input ||
    input.operation !== "sendMessage" ||
    input.outcome.status !== "accepted" ||
    !hasOrderId(input.payload)
  )
    return "waiting";
  return input.id === resumedId ? "resumed" : "stored";
}
