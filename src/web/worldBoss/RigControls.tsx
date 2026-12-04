import type { AttackId } from "../../domain/worldBoss/attack.ts";
import type { AttackProgress } from "../../domain/worldBoss/attackProgress.ts";
import {
  notificationHoldActionOf,
  notificationReleaseActionOf,
} from "../../domain/worldBoss/experimentGuide.ts";
import { HOLD_POINT_LABEL } from "../../domain/worldBoss/experimentProcedure.ts";
import type { TerminalNotificationStatus } from "../../domain/worldBoss/notificationControl.ts";
import { pendingVersionsTextOf } from "../../domain/worldBoss/notificationLog.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import { NOTIFICATION_HOLD_NOT_APPLICABLE_REASON } from "../../domain/worldBoss/stepApplicability.ts";

const MIN_SIMULTANEOUS_RELEASE_COUNT = 2;

// notifications は、通知で表示を作る実行での、端末ごとの通知の保留の状態。読直しの実行では null
type RigControlsProps = {
  notifications: TerminalNotificationStatus[] | null;
  onHoldNotifications: (playerId: PlayerId) => void;
  onReleaseNotifications: (playerId: PlayerId) => void;
  progresses: AttackProgress[];
  labels: ReadonlyMap<AttackId, string>;
  armedPlayerIds: PlayerId[];
  busy: boolean;
  onArmHold: (playerId: PlayerId) => void;
  onRelease: (attackIds: AttackId[]) => void;
};

type HoldArmingProps = Pick<RigControlsProps, "armedPlayerIds" | "busy" | "onArmHold">;

const HoldArming = ({ armedPlayerIds, busy, onArmHold }: HoldArmingProps) => (
  <ul className="rig-list">
    {playerIdSchema.options.map((playerId) =>
      armedPlayerIds.includes(playerId) ? (
        <li key={playerId} className="rig-tag" data-hold-armed={playerId}>
          仕掛け済み：{PLAYER_LABEL[playerId]}の次の攻撃を止めます
        </li>
      ) : (
        <li key={playerId}>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => onArmHold(playerId)}
          >
            {PLAYER_LABEL[playerId]}の次の攻撃に保留を仕掛ける
          </button>
        </li>
      ),
    )}
  </ul>
);

type HeldAttacksProps = Pick<RigControlsProps, "labels" | "busy" | "onRelease"> & {
  held: AttackProgress[];
};

const HeldAttacks = ({ held, labels, busy, onRelease }: HeldAttacksProps) => (
  <ul className="rig-list">
    {held.map(({ attackId }) => (
      <li key={attackId} data-held-attack-id={attackId}>
        <span className="rig-tag">{labels.get(attackId) ?? attackId}を保留中</span>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => onRelease([attackId])}
        >
          解放
        </button>
      </li>
    ))}
    {held.length >= MIN_SIMULTANEOUS_RELEASE_COUNT && (
      <li>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => onRelease(held.map(({ attackId }) => attackId))}
        >
          保留中の攻撃を同時に解放
        </button>
      </li>
    )}
  </ul>
);

type NotificationHoldProps = Pick<
  RigControlsProps,
  "busy" | "onHoldNotifications" | "onReleaseNotifications"
> & { status: TerminalNotificationStatus };

const NotificationHold = ({ status, busy, ...actions }: NotificationHoldProps) => {
  const { playerId, holding } = status;
  return holding ? (
    <li data-notification-hold={playerId}>
      <span className="rig-tag">
        {PLAYER_LABEL[playerId]}への通知を保留中（{pendingVersionsTextOf(status)}）
      </span>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => actions.onReleaseNotifications(playerId)}
      >
        {notificationReleaseActionOf(playerId)}
      </button>
    </li>
  ) : (
    <li>
      <button
        type="button"
        className="quiet"
        disabled={busy}
        onClick={() => actions.onHoldNotifications(playerId)}
      >
        {notificationHoldActionOf(playerId)}
      </button>
    </li>
  );
};

type NotificationHoldsProps = Pick<
  RigControlsProps,
  "notifications" | "busy" | "onHoldNotifications" | "onReleaseNotifications"
>;

// 端末別の通知の保留と解放。通知で表示を作る実行でだけ使える
const NotificationHolds = ({ notifications, ...rest }: NotificationHoldsProps) => (
  <div className="notification-holds" aria-label="端末への通知の保留">
    <h3>端末への通知の保留</h3>
    {notifications === null ? (
      <p className="fact fact-unobserved" data-notification-holds="notApplicable">
        適用不能：{NOTIFICATION_HOLD_NOT_APPLICABLE_REASON}
      </p>
    ) : (
      <>
        <p className="hint">
          保留した端末への通知は、配送されずに溜まります。解放すると、溜まった順に届きます。
        </p>
        <ul className="rig-list" data-notification-holds="applicable">
          {notifications.map((status) => (
            <NotificationHold key={status.playerId} status={status} {...rest} />
          ))}
        </ul>
      </>
    )}
  </div>
);

export const RigControls = (props: RigControlsProps) => {
  const held = props.progresses.filter((progress) => progress.heldNow);
  return (
    <section className="run-section rig" aria-labelledby="rig-heading">
      <h2 id="rig-heading">{OBSERVATION_SOURCE_LABEL.experimentRig}（教材の操作）</h2>
      <p className="hint">
        押した攻撃を{HOLD_POINT_LABEL.beforeAcceptance}
        で止め、届く順を入れ替えます。AWS
        の動作ではなく、教材が行う操作です。保留は、押す前に仕掛けます。
      </p>
      <HoldArming {...props} />
      {held.length === 0 ? (
        <p className="hint">保留中の攻撃はありません。</p>
      ) : (
        <HeldAttacks held={held} {...props} />
      )}
      <NotificationHolds {...props} />
    </section>
  );
};
