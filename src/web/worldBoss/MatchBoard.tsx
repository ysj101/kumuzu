import { attackLabelsOf, isHoldArmedForNextAttack } from "../../domain/worldBoss/attackNaming.ts";
import { attackProgressesOf } from "../../domain/worldBoss/attackProgress.ts";
import { latestConfirmedObservationOf } from "../../domain/worldBoss/confirmedObservation.ts";
import { DISPLAY_METHOD_SUMMARY } from "../../domain/worldBoss/displayResolution.ts";
import { terminalNotificationStatusesOf } from "../../domain/worldBoss/notificationLog.ts";
import { playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import { executionOfRun } from "../../domain/worldBoss/stepApplicability.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";
import { WorldBossAssessments } from "./WorldBossAssessments.tsx";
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
      <div className="match-board" data-guided={active.experiment !== null}>
        {active.experiment !== null && (
          <ExperimentGuide experiment={active.experiment} record={record} execution={execution} />
        )}
        <div className="match-column">
          <section className="run-section" aria-labelledby="terminals-heading">
            <h2 id="terminals-heading">二人の端末</h2>
            <p className="hint" data-run-display-method={display.method}>
              この実行では、{DISPLAY_METHOD_SUMMARY[display.method]}。
              {display.method === "reread"
                ? "相手の攻撃の確定は、「表示を更新」を押すまで現れません。"
                : "表示HP は届いた通知だけで進み、攻撃の状態は自分の攻撃への応答で進みます。"}
            </p>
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
          <AttackOrders observations={observations} labels={labels} />
        </div>
      </div>
      <ObservationHistory observations={observations} labels={labels} />
    </>
  );
};

// 一局の操作と観察。端末の表示も確定状態も、実行部から読み出した観測記録だけから作る
export const MatchBoard = ({ active, match }: MatchBoardProps) => (
  <>
    <WorldBossAssessments
      run={active.run}
      record={active.record}
      experimentId={active.experiment?.id}
    />
    {active.record === null ? (
      <UnreadRecord match={match} />
    ) : (
      <ReadMatch active={active} match={match} record={active.record} />
    )}
  </>
);
