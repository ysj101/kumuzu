import type { AttackId } from "../../domain/worldBoss/attack.ts";
import { DEFEATED_HP } from "../../domain/worldBoss/bossState.ts";
import type { ConfirmedObservation } from "../../domain/worldBoss/confirmedObservation.ts";
import type { TerminalNotificationStatus } from "../../domain/worldBoss/notificationControl.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";
import { ATTACK_DISPLAY_STATUS_LABEL } from "../../domain/worldBoss/terminalDisplay.ts";
import type { TerminalReading } from "../../domain/worldBoss/terminalDisplayLog.ts";

const DATABASE = OBSERVATION_SOURCE_LABEL.database;
const COMPARISON_ROW_COUNT = 3;

type Labels = ReadonlyMap<AttackId, string>;
type Observed = Extract<ConfirmedObservation, { status: "observed" }>;

const ReadTime = ({ observation }: { observation: ConfirmedObservation }) =>
  observation.status === "observed" ? (
    <>
      {DATABASE} で確認
      <span className="read-time" data-read-sequence={observation.sequence}>
        観測 {observation.sequence} の時点で読出し
      </span>
    </>
  ) : (
    <>{DATABASE}（未観察）</>
  );

const UnobservedCell = ({ observation }: { observation: ConfirmedObservation }) => (
  <td
    rowSpan={COMPARISON_ROW_COUNT}
    className="fact-unobserved"
    data-confirmed-status={observation.status}
  >
    {observation.status === "readFailed"
      ? `未観察：観測 ${observation.sequence} の読出しに失敗しました（${observation.reason}）。前に読み出した状態は表示しません。`
      : `未観察：この実行では、まだ ${DATABASE} を読み出していません。`}
  </td>
);

const WinnerCell = ({ observation, labels }: { observation: Observed; labels: Labels }) => {
  const { lastHit } = observation.confirmed.boss;
  return (
    <td data-winner={lastHit?.winnerPlayerId ?? "none"}>
      {lastHit === null ? (
        "勝者 未確定"
      ) : (
        <>
          <strong>勝者 {PLAYER_LABEL[lastHit.winnerPlayerId]}</strong>
          <span className="read-time">
            決定打：{labels.get(lastHit.decisiveAttackId) ?? lastHit.decisiveAttackId}（攻撃ID{" "}
            <code>{lastHit.decisiveAttackId}</code>）
          </span>
        </>
      )}
    </td>
  );
};

type HpCellProps = { reading: TerminalReading; observation: ConfirmedObservation };

const TerminalHpCell = ({ reading, observation }: HpCellProps) => {
  const { displayedHp } = reading.display;
  const differs =
    observation.status === "observed" && observation.confirmed.boss.confirmedHp !== displayedHp;
  return (
    <td data-differs={differs} data-terminal-hp={displayedHp}>
      表示HP {displayedHp}
      {displayedHp === DEFEATED_HP && <span className="defeated-tag">討伐済み</span>}
      {differs && <span className="differs-tag">{DATABASE} の読出しと違う</span>}
    </td>
  );
};

const TerminalAttacksCell = ({ reading, labels }: { reading: TerminalReading; labels: Labels }) => (
  <td>
    {reading.display.attacks.length === 0
      ? "攻撃なし"
      : reading.display.attacks.map((attack) => (
          <p key={attack.attackId}>
            {labels.get(attack.attackId) ?? attack.attackId}：
            <span className="attack-status" data-status={attack.status}>
              {ATTACK_DISPLAY_STATUS_LABEL[attack.status]}
            </span>
          </p>
        ))}
  </td>
);

// notifications は、通知で表示を作る実行での、端末ごとの通知の保留の状態。読直しの実行では空
type ComparisonProps = {
  observation: ConfirmedObservation;
  terminals: TerminalReading[];
  notifications: TerminalNotificationStatus[];
  labels: Labels;
};

const Comparison = ({ observation, terminals, notifications, labels }: ComparisonProps) => (
  <table className="comparison">
    <thead>
      <tr>
        <th scope="col" />
        <th scope="col">
          <ReadTime observation={observation} />
        </th>
        {terminals.map(({ display }) => (
          <th key={display.playerId} scope="col">
            {PLAYER_LABEL[display.playerId]}の端末の表示
            {notifications.some(
              (status) => status.playerId === display.playerId && status.holding,
            ) && (
              <span className="rig-tag" data-held-column={display.playerId}>
                {OBSERVATION_SOURCE_LABEL.experimentRig}で通知を保留中
              </span>
            )}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      <tr>
        <th scope="row">HP</th>
        {observation.status === "observed" ? (
          <td data-confirmed-hp={observation.confirmed.boss.confirmedHp}>
            確定HP {observation.confirmed.boss.confirmedHp}
            {observation.confirmed.boss.confirmedHp === DEFEATED_HP && (
              <span className="defeated-tag">討伐済み</span>
            )}
          </td>
        ) : (
          <UnobservedCell observation={observation} />
        )}
        {terminals.map((reading) => (
          <TerminalHpCell
            key={reading.display.playerId}
            reading={reading}
            observation={observation}
          />
        ))}
      </tr>
      <tr>
        <th scope="row">バージョン</th>
        {observation.status === "observed" && (
          <td data-state-version={observation.confirmed.boss.stateVersion}>
            状態バージョン {observation.confirmed.boss.stateVersion}
          </td>
        )}
        {terminals.map(({ display }) => (
          <td key={display.playerId}>最終受信 {display.lastReceivedVersion}</td>
        ))}
      </tr>
      <tr>
        <th scope="row">最後の一撃／攻撃の状態</th>
        {observation.status === "observed" && (
          <WinnerCell observation={observation} labels={labels} />
        )}
        {terminals.map((reading) => (
          <TerminalAttacksCell key={reading.display.playerId} reading={reading} labels={labels} />
        ))}
      </tr>
    </tbody>
  </table>
);

type ObservationPanelProps = ComparisonProps & { busy: boolean; onRead: () => void };

export const ObservationPanel = ({ busy, onRead, ...comparison }: ObservationPanelProps) => {
  const { observation } = comparison;
  const boss = observation.status === "observed" ? observation.confirmed.boss : null;
  return (
    <section className="run-section" aria-labelledby="observation-heading">
      <h2 id="observation-heading">DBの確定状態</h2>
      <div className="observation-actions">
        <button type="button" className="primary" disabled={busy} onClick={onRead}>
          {DATABASE} を読み出す
        </button>
      </div>
      {boss && (
        <strong className="boss-result">
          HP {boss.confirmedHp}・勝者{" "}
          {boss.lastHit ? PLAYER_LABEL[boss.lastHit.winnerPlayerId] : "未確定"}
        </strong>
      )}
      {observation.status === "readFailed" && <p role="alert">読出し失敗：{observation.reason}</p>}
      <details>
        <summary>端末と比較</summary>
        <Comparison {...comparison} />
      </details>
      {observation.status === "observed" && observation.laterObservationCount > 0 && (
        <p className="fact fact-unobserved" data-stale-read="true">
          操作後の状態を読み直してください。
        </p>
      )}
    </section>
  );
};
