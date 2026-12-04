import type { AttackId } from "../../domain/worldBoss/attack.ts";
import type { AttackProgress } from "../../domain/worldBoss/attackProgress.ts";
import { DEFEATED_HP } from "../../domain/worldBoss/bossState.ts";
import { HOLD_POINT_LABEL } from "../../domain/worldBoss/experimentProcedure.ts";
import { PLAYER_LABEL } from "../../domain/worldBoss/player.ts";
import {
  ATTACK_DISPLAY_STATUS_LABEL,
  type AttackDisplay,
} from "../../domain/worldBoss/terminalDisplay.ts";
import type { TerminalReading } from "../../domain/worldBoss/terminalDisplayLog.ts";

type AttackLineProps = { attack: AttackDisplay; label: string; heldNow: boolean };

const AttackLine = ({ attack, label, heldNow }: AttackLineProps) => (
  <li data-attack-id={attack.attackId}>
    <span>{label}</span>
    <span className="attack-status" data-status={attack.status}>
      {ATTACK_DISPLAY_STATUS_LABEL[attack.status]}
    </span>
    {heldNow && (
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

type TerminalPanelProps = {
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
          <dt>最終受信バージョン</dt>
          <dd data-last-received-version={display.lastReceivedVersion}>
            {display.lastReceivedVersion}
          </dd>
        </div>
      </dl>
      <div className="terminal-actions">
        <button type="button" className="primary" disabled={props.busy} onClick={props.onPress}>
          攻撃する
        </button>
        <button type="button" className="quiet" disabled={props.busy} onClick={props.onRefresh}>
          表示を更新
        </button>
      </div>
      {props.holdArmed && (
        <p className="rig-tag">
          実験装置が、次の攻撃を{HOLD_POINT_LABEL.beforeAcceptance}で止めます
        </p>
      )}
      {display.attacks.length === 0 ? (
        <p className="hint">まだ攻撃していません。</p>
      ) : (
        <ul className="terminal-attacks" aria-label={`${name}の攻撃の状態`}>
          {display.attacks.map((attack) => (
            <AttackLine
              key={attack.attackId}
              attack={attack}
              label={labels.get(attack.attackId) ?? attack.attackId}
              heldNow={progresses.some(
                (progress) => progress.attackId === attack.attackId && progress.heldNow,
              )}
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
      <ReceivedNote reading={reading} />
    </article>
  );
};
