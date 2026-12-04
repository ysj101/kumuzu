import { z } from "zod";
import type { RunId } from "../../domain/worldBoss/attack.ts";
import {
  observationEventSchema,
  type ObservationEvent,
  type ObservationLog,
  type UnnumberedObservation,
} from "../../domain/worldBoss/observationEvent.ts";
import { createObservationWaiters, type ObservationMatcher } from "./observationWaiters.ts";

const FIRST_SEQUENCE = 1;

export type ObservationRecorder = {
  // 実行の中で一意な観測番号を付けて記録する。契約に合わない観測は記録せずに失敗する
  record: (runId: RunId, observation: UnnumberedObservation) => ObservationEvent;
  // その実行の観測を観測番号の順で返す。記録が無い実行では空
  read: (runId: RunId) => ObservationLog;
  // 合う観測が記録済みならすぐに、まだなら記録されたときに返す。limitMs までに現れなければ undefined
  whenRecorded: (
    runId: RunId,
    matches: ObservationMatcher,
    limitMs: number,
  ) => Promise<ObservationEvent | undefined>;
};

const numberedEvent = (
  runId: RunId,
  sequence: number,
  observation: UnnumberedObservation,
): ObservationEvent => {
  const parsed = observationEventSchema.safeParse({ ...observation, runId, sequence });
  if (!parsed.success) {
    throw new Error(`実行 ${runId} の観測を記録できません: ${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
};

// 観測記録は実行部のメモリにだけ持つ。実行部を再起動すると消える
export const createObservationRecorder = (): ObservationRecorder => {
  const eventsByRunId = new Map<RunId, ObservationEvent[]>();
  const waiters = createObservationWaiters();
  return {
    record: (runId, observation) => {
      const events = eventsByRunId.get(runId) ?? [];
      const event = numberedEvent(runId, FIRST_SEQUENCE + events.length, observation);
      eventsByRunId.set(runId, [...events, event]);
      waiters.notify(event);
      return event;
    },
    read: (runId) => [...(eventsByRunId.get(runId) ?? [])],
    whenRecorded: async (runId, matches, limitMs) =>
      (eventsByRunId.get(runId) ?? []).find(matches) ?? waiters.wait(runId, matches, limitMs),
  };
};
