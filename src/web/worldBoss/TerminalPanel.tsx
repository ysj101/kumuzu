import type { AttackId } from "../../domain/worldBoss/attack.ts";
import type { AttackProgress } from "../../domain/worldBoss/attackProgress.ts";
import { DEFEATED_HP } from "../../domain/worldBoss/bossState.ts";
import {
  DISPLAY_METHOD_LABEL,
  UNDECLARED_REREAD_NOTE,
  type TerminalDisplaySetup,
} from "../../domain/worldBoss/displayResolution.ts";
import type { TerminalNotificationStatus } from "../../domain/worldBoss/notificationControl.ts";
import { pendingVersionsTextOf } from "../../domain/worldBoss/notificationLog.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { HOLD_POINT_LABEL } from "../../domain/worldBoss/experimentProcedure.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";
import {
  ATTACK_DISPLAY_STATUS_LABEL,
  type AttackDisplay,
} from "../../domain/worldBoss/terminalDisplay.ts";
import type { TerminalReading } from "../../domain/worldBoss/terminalDisplayLog.ts";

type AttackLineProps = {
  attack: AttackDisplay;
  label: string;
  progress: AttackProgress | undefined;
};

const AttackLine = ({ attack, label, progress }: AttackLineProps) => (
  <li data-attack-id={attack.attackId}>
    <span>{label}</span>
    <span className="attack-status" data-status={attack.status}>
      {ATTACK_DISPLAY_STATUS_LABEL[attack.status]}
    </span>
    {attack.status === "accepted" && progress?.result && (
      <strong>
        集計結果{" "}
        {progress.result.outcome === "rejectedAfterDefeat"
          ? "討伐後のため不成立"
          : progress.result.decisive
            ? "最後の一撃"
            : "命中"}
      </strong>
    )}
    {progress?.heldNow && (
      <span className="rig-tag">実験装置で保留中（{HOLD_POINT_LABEL.beforeAcceptance}）</span>
    )}
  </li>
);

const ReceivedNote = ({ reading }: { reading: TerminalReading }) => (
  <p className="hint" data-reflected-at={reading.reflectedAtSequence ?? "never"}>
    {reading.reflectedAtSequence === null
      ? "まだ何も受け取っていません（実行を始めたときの表示）"
      : `観測 ${reading.reflectedAtSequence} の時点で受け取った表示`}
  </p>
);

const DISPLAY_METHOD_NOTE: Record<TerminalDisplaySetup["method"], string> = {
  reread: "「表示を更新」で、この端末が確定状態を読み直す",
  notification: "AppSync Eventsから届いた最新バージョンを表示する",
};

// この実行で、この端末の表示がどう作られるか
const DisplayMethodNote = ({ display }: { display: TerminalDisplaySetup }) => (
  <p className="display-method" data-display-method={display.method}>
    表示の作り方：<strong>{DISPLAY_METHOD_LABEL[display.method]}</strong>（
    {DISPLAY_METHOD_NOTE[display.method]}）
    {display.method === "reread" && !display.declared && (
      <span className="hint">{UNDECLARED_REREAD_NOTE}</span>
    )}
  </p>
);

const HeldNotificationNote = ({ notification }: { notification: TerminalNotificationStatus }) => (
  <p className="rig-tag" data-notification-held={notification.pendingUpdates.length}>
    {OBSERVATION_SOURCE_LABEL.experimentRig}で保留：この端末への通知を止めています（
    {pendingVersionsTextOf(notification)}）
  </p>
);

// notification は、通知で表示を作る実行での、この端末への通知の保留の状態。読直しの実行では null
type TerminalPanelProps = {
  display: TerminalDisplaySetup;
  notification: TerminalNotificationStatus | null;
  reading: TerminalReading;
  progresses: AttackProgress[];
  labels: ReadonlyMap<AttackId, string>;
  holdArmed: boolean;
  busy: boolean;
  onPress: () => void;
  onRefresh: () => void;
};

export const TerminalPanel = (props: TerminalPanelProps) => {
  const { reading, progresses, labels } = props;
  const { display } = reading;
  const name = PLAYER_LABEL[display.playerId];
  return (
    <article
      className="terminal"
      aria-label={`${name}の端末の操作と表示`}
      data-player-id={display.playerId}
    >
      <h3>{name}の端末</h3>

      <dl className="terminal-facts">
        <div>
          <dt>表示HP</dt>
          <dd className="terminal-hp" data-displayed-hp={display.displayedHp}>
            {display.displayedHp}
            {display.displayedHp === DEFEATED_HP && <span className="defeated-tag">討伐済み</span>}
          </dd>
        </div>
        <div>
          <dt>受信版</dt>
          <dd data-last-received-version={display.lastReceivedVersion}>
            {display.lastReceivedVersion}
          </dd>
        </div>
      </dl>
      {props.notification?.holding === true && (
        <HeldNotificationNote notification={props.notification} />
      )}
      <div className="terminal-actions">
        <button type="button" className="primary" disabled={props.busy} onClick={props.onPress}>
          攻撃する
        </button>
        {props.display.method === "reread" && (
          <button type="button" className="quiet" disabled={props.busy} onClick={props.onRefresh}>
            表示を更新
          </button>
        )}
      </div>
      {props.holdArmed && (
        <p className="rig-tag">
          実験装置が、次の攻撃を{HOLD_POINT_LABEL.beforeAcceptance}で止めます
        </p>
      )}
      {display.attacks.length > 0 && (
        <ul className="terminal-attacks" aria-label={`${name}の攻撃の状態`}>
          {display.attacks.map((attack) => (
            <AttackLine
              key={attack.attackId}
              attack={attack}
              label={labels.get(attack.attackId) ?? attack.attackId}
              progress={progresses.find((p) => p.attackId === attack.attackId)}
            />
          ))}
        </ul>
      )}
      {reading.failedRefresh !== null && (
        <p className="fact fact-failed">
          表示を更新できませんでした（観測 {reading.failedRefresh.sequence}）：
          {reading.failedRefresh.reason}
        </p>
      )}
      <details>
        <summary>受信の詳細</summary>
        <DisplayMethodNote display={props.display} />
        <ReceivedNote reading={reading} />
      </details>
    </article>
  );
};
