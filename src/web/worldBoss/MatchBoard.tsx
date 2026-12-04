import { attackLabelsOf, isHoldArmedForNextAttack } from "../../domain/worldBoss/attackNaming.ts";
import { attackProgressesOf } from "../../domain/worldBoss/attackProgress.ts";
import { latestConfirmedObservationOf } from "../../domain/worldBoss/confirmedObservation.ts";
import { playerIdSchema } from "../../domain/worldBoss/player.ts";
import { terminalReadingOf } from "../../domain/worldBoss/terminalDisplayLog.ts";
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
  return (
    <>
      <div className="match-board" data-guided={active.experiment !== null}>
        {active.experiment !== null && (
          <ExperimentGuide experiment={active.experiment} record={record} />
        )}
        <div className="match-column">
          <section className="run-section" aria-labelledby="terminals-heading">
            <h2 id="terminals-heading">二人の端末</h2>
            <p className="hint">
              端末の表示は、その端末が受け取った応答と「表示を更新」だけで進みます。相手の攻撃の確定は、それまで現れません。
            </p>
            <div className="terminals">
              {terminals.map((reading) => (
                <TerminalPanel
                  key={reading.display.playerId}
                  reading={reading}
                  progresses={progresses}
                  labels={labels}
                  holdArmed={armedPlayerIds.includes(reading.display.playerId)}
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
          />
        </div>
        <div className="match-column">
          <ObservationPanel
            observation={latestConfirmedObservationOf(observations)}
            terminals={terminals}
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
export const MatchBoard = ({ active, match }: MatchBoardProps) =>
  active.record === null ? (
    <UnreadRecord match={match} />
  ) : (
    <ReadMatch active={active} match={match} record={active.record} />
  );
