import type { RunId } from "../../domain/worldBoss/attack.ts";
import type { ObservationEvent } from "../../domain/worldBoss/observationEvent.ts";

export type ObservationMatcher = (event: ObservationEvent) => boolean;

type Waiter = { matches: ObservationMatcher; wake: (event: ObservationEvent) => void };

export type ObservationWaiters = {
  notify: (event: ObservationEvent) => void;
  // 合う観測が notify されるまで待つ。limitMs までに現れなければ undefined
  wait: (
    runId: RunId,
    matches: ObservationMatcher,
    limitMs: number,
  ) => Promise<ObservationEvent | undefined>;
};

export const createObservationWaiters = (): ObservationWaiters => {
  const waitersByRunId = new Map<RunId, Set<Waiter>>();
  const waitersOf = (runId: RunId): Set<Waiter> => {
    const waiters = waitersByRunId.get(runId) ?? new Set<Waiter>();
    waitersByRunId.set(runId, waiters);
    return waiters;
  };
  return {
    notify: (event) => {
      [...waitersOf(event.runId)]
        .filter((waiter) => waiter.matches(event))
        .forEach((waiter) => waiter.wake(event));
    },
    wait: (runId, matches, limitMs) =>
      new Promise((resolve) => {
        const waiters = waitersOf(runId);
        const timeout = setTimeout(() => {
          waiters.delete(waiter);
          resolve(undefined);
        }, limitMs);
        const waiter: Waiter = {
          matches,
          wake: (event) => {
            clearTimeout(timeout);
            waiters.delete(waiter);
            resolve(event);
          },
        };
        waiters.add(waiter);
      }),
  };
};
