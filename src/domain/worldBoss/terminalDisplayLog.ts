import type { ObservationEvent } from "./observationEvent.ts";
import type { PlayerId } from "./player.ts";
import type { TerminalDisplay } from "./terminalDisplay.ts";
import { initialTerminalDisplayOf } from "./terminalDisplayProgress.ts";

type TerminalReflectedEvent = Extract<ObservationEvent, { point: "terminalReflected" }>;

// reflectedAtSequence は、いまの表示になった観測番号。まだ何も受け取っていなければ null。
// failedRefresh は、最後の表示の更新が失敗していたときの理由（表示はその前のまま）
export type TerminalReading = {
  display: TerminalDisplay;
  reflectedAtSequence: number | null;
  failedRefresh: { sequence: number; reason: string } | null;
};

const reflectionsOf = (events: ObservationEvent[], playerId: PlayerId): TerminalReflectedEvent[] =>
  events
    .flatMap((event) =>
      event.point === "terminalReflected" && event.terminalPlayerId === playerId ? [event] : [],
    )
    .toSorted((earlier, later) => earlier.sequence - later.sequence);

const failedRefreshOf = (
  latest: TerminalReflectedEvent | undefined,
): TerminalReading["failedRefresh"] =>
  latest === undefined || latest.outcome.status === "observed"
    ? null
    : { sequence: latest.sequence, reason: latest.outcome.reason };

// 端末がいま見せている内容を、観測記録の端末反映から読む。確定状態の読出しは見ない
export const terminalReadingOf = (
  initialHp: number,
  events: ObservationEvent[],
  playerId: PlayerId,
): TerminalReading => {
  const reflections = reflectionsOf(events, playerId);
  const shown = reflections.flatMap(({ sequence, outcome }) =>
    outcome.status === "observed" ? [{ sequence, display: outcome.response }] : [],
  );
  const latestShown = shown.at(-1);
  return {
    display: latestShown?.display ?? initialTerminalDisplayOf(playerId, initialHp),
    reflectedAtSequence: latestShown?.sequence ?? null,
    failedRefresh: failedRefreshOf(reflections.at(-1)),
  };
};
