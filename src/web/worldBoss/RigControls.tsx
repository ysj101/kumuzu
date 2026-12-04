import type { AttackId } from "../../domain/worldBoss/attack.ts";
import type { AttackProgress } from "../../domain/worldBoss/attackProgress.ts";
import { HOLD_POINT_LABEL } from "../../domain/worldBoss/experimentProcedure.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";

const MIN_SIMULTANEOUS_RELEASE_COUNT = 2;

type RigControlsProps = {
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
    </section>
  );
};
