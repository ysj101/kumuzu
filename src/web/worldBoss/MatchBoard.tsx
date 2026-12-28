import { RunDetails } from "../Execution.tsx";
import { attackLabelsOf, isHoldArmedForNextAttack } from "../../domain/worldBoss/attackNaming.ts";
import { attackProgressesOf } from "../../domain/worldBoss/attackProgress.ts";
import { latestConfirmedObservationOf } from "../../domain/worldBoss/confirmedObservation.ts";
import { DISPLAY_METHOD_LABEL } from "../../domain/worldBoss/displayResolution.ts";
import { terminalNotificationStatusesOf } from "../../domain/worldBoss/notificationLog.ts";
import { playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import { executionOfRun } from "../../domain/worldBoss/stepApplicability.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";

import { E2_LAST_HIT_EXPERIMENT } from "../../domain/worldBoss/experimentMenu.ts";
import { ExperimentGuide } from "./ExperimentGuide.tsx";
import { AttackOrders, ObservationHistory } from "./ObservationHistory.tsx";
import { ObservationPanel } from "./ObservationPanel.tsx";
import { RigControls } from "./RigControls.tsx";
import { TerminalPanel } from "./TerminalPanel.tsx";
import type { ActiveRun, MatchRecord, WorldBossRunState } from "./useWorldBossRun.ts";

type MatchBoardProps = { active: ActiveRun; match: WorldBossRunState };

const UnreadRecord = ({ match }: { match: WorldBossRunState }) => (
  <section className="run-section" aria-labelledby="unread-heading">
    <h2 id="unread-heading">端末と確定状態</h2>
    <p className="fact fact-unobserved" data-record-unread="true">
      未観察：この実行の観測記録を、ローカル実行部から読み出せていません。前に読み出した端末の表示や確定状態は表示しません。
    </p>
    <button
      type="button"
      className="quiet"
      disabled={match.busy}
      onClick={() => void match.reloadRecord()}
    >
      観測記録を読み直す
    </button>
  </section>
);

type ReadMatchProps = MatchBoardProps & { record: MatchRecord };

const ReadMatch = ({ active, match, record }: ReadMatchProps) => {
  const { observations, executedSteps } = record;
  const automatic = active.experiment?.id === E2_LAST_HIT_EXPERIMENT.id;
  const labels = attackLabelsOf(observations);
  const progresses = attackProgressesOf(observations);
  const playerIds = playerIdSchema.options;
  const terminals = playerIds.map((playerId) =>
    terminalReadingOf(active.run.initialHp, observations, playerId),
  );
  const armedPlayerIds = playerIds.filter((playerId) =>
    isHoldArmedForNextAttack(executedSteps, playerId),
  );
  const execution = executionOfRun(active.run.configuration);
  const display = execution?.display ?? { method: "reread", declared: false };
  // 通知で表示を作る実行でだけ、端末ごとの通知の保留を扱う。読直しの実行では null
  const notifications =
    display.method === "notification"
      ? terminalNotificationStatusesOf(executedSteps, observations)
      : null;
  const notificationOf = (playerId: PlayerId) =>
    notifications?.find((status) => status.playerId === playerId) ?? null;
  return (
    <>
      {automatic ? (
        <AttackOrders observations={observations} labels={labels} />
      ) : (
        active.experiment !== null && (
          <ExperimentGuide experiment={active.experiment} record={record} execution={execution} />
        )
      )}
      <div className="match-board">
        <div className="match-column">
          <section className="run-section" aria-labelledby="terminals-heading">
            <h2 id="terminals-heading">端末（{DISPLAY_METHOD_LABEL[display.method]}）</h2>
            <div className="terminals">
              {terminals.map((reading) => (
                <TerminalPanel
                  key={reading.display.playerId}
                  reading={reading}
                  progresses={progresses}
                  labels={labels}
                  holdArmed={armedPlayerIds.includes(reading.display.playerId)}
                  display={display}
                  notification={notificationOf(reading.display.playerId)}
                  busy={match.busy}
                  onPress={() => void match.press(reading.display.playerId)}
                  onRefresh={() => void match.refreshTerminal(reading.display.playerId)}
                />
              ))}
            </div>
          </section>
          <RigControls
            progresses={progresses}
            labels={labels}
            armedPlayerIds={armedPlayerIds}
            busy={match.busy}
            onArmHold={(playerId) => void match.armHold(playerId)}
            onRelease={(attackIds) => void match.release(attackIds)}
            notifications={notifications}
            onHoldNotifications={(playerId) => void match.holdNotifications(playerId)}
            onReleaseNotifications={(playerId) => void match.releaseNotifications(playerId)}
          />
        </div>
        <div className="match-column">
          <ObservationPanel
            observation={latestConfirmedObservationOf(observations)}
            terminals={terminals}
            notifications={notifications ?? []}
            labels={labels}
            busy={match.busy}
            onRead={() => void match.readConfirmedState()}
          />
        </div>
      </div>
      <RunDetails className="run-section" title="攻撃順・観測履歴">
        {!automatic && <AttackOrders observations={observations} labels={labels} />}
        <ObservationHistory observations={observations} labels={labels} />
      </RunDetails>
    </>
  );
};

// 一局の操作と観察。端末の表示も確定状態も、実行部から読み出した観測記録だけから作る
export const MatchBoard = ({ active, match }: MatchBoardProps) => (
  <>
    {active.record === null ? (
      <UnreadRecord match={match} />
    ) : (
      <ReadMatch active={active} match={match} record={active.record} />
    )}
  </>
);
