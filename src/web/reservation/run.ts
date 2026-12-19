import type { Assessment } from "../../domain/assessment.ts";
import { assessReservation } from "../../domain/reservation/assessment.ts";
import type { Method, Sale } from "../../domain/reservation/sale.ts";

export type ReservationRun = {
  id: string;
  design: string;
  sale: Sale;
  assessments: readonly Assessment[];
};

export function newReservationRun(
  design: string,
  method: Method,
  extended: boolean,
): ReservationRun {
  const sale: Sale = { method, history: [] };
  return { id: crypto.randomUUID(), design, sale, assessments: assessReservation(sale, extended) };
}

export function finishReservationRun(run: ReservationRun, extended: boolean): ReservationRun {
  return { ...run, assessments: assessReservation(run.sale, extended, true) };
}

export function retryReservationRun(
  run: ReservationRun,
  extended: boolean,
  past: readonly ReservationRun[],
) {
  return {
    run: newReservationRun(run.design, run.sale.method, extended),
    past: [finishReservationRun(run, extended), ...past],
  };
}

// React の再描画を待たずにロックし、同じ版への連続クリックを防ぐ。
export async function withReservationLock(
  lock: { current: boolean },
  operation: () => Promise<void>,
) {
  if (lock.current) return;
  lock.current = true;
  try {
    await operation();
  } finally {
    lock.current = false;
  }
}
