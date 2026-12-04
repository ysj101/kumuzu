import type { ConfirmedSnapshot } from "../../domain/worldBoss/bossState.ts";
import { COMPONENT_KIND_LABEL } from "../../domain/worldBoss/component.ts";
import { resolveConfiguration } from "../../domain/worldBoss/configurationResolution.ts";
import {
  isSameWorldBossConfiguration,
  type WorldBossConfigurationSnapshot,
} from "../../domain/worldBoss/configurationSnapshot.ts";
import { OBSERVATION_SOURCE_LABEL } from "../../domain/worldBoss/observationPoint.ts";
import { PLAYER_LABEL, playerIdSchema, type PlayerId } from "../../domain/worldBoss/player.ts";
import type { WorldBossRun } from "../../domain/worldBoss/run.ts";
import { storageBindingOf } from "../../domain/worldBoss/storageBinding.ts";
import { ATTACK_DISPLAY_STATUS_LABEL } from "../../domain/worldBoss/terminalDisplay.ts";
import type { ActiveRun, AttackResponse } from "./useWorldBossRun.ts";

const CONFIRMED_BY_DATABASE = `${OBSERVATION_SOURCE_LABEL.database} で確認`;

const StorageBindingNote = ({ run }: { run: WorldBossRun }) => {
  const resolution = resolveConfiguration(run.configuration);
  if (resolution.status === "unresolved") {
    return null;
  }
  const binding = storageBindingOf(resolution.execution, run.runId);
  const table = run.configuration.nodes.find((node) => node.id === binding.tableNodeId);
  return (
    <p className="fact" data-binding-node-id={binding.tableNodeId}>
      図の「{table?.label}」（{COMPONENT_KIND_LABEL.dynamoDbTable}）の保存先：テーブル{" "}
      <code>{binding.tableName}</code> のうち、実行ID <code>{binding.runId}</code> の項目
    </p>
  );
};

type RunSummaryProps = { run: WorldBossRun; current: WorldBossConfigurationSnapshot };

const RunSummary = ({ run, current }: RunSummaryProps) => {
  const edited = !isSameWorldBossConfiguration(run.configuration, current);
  return (
    <section className="run-section" aria-labelledby="active-run-heading">
      <h2 id="active-run-heading">実行中の実行</h2>
      <p className="fact">
        実行ID <code>{run.runId}</code>／初期HP {run.initialHp}
      </p>
      <p className="fixed-configuration" data-edited={edited}>
        この実行の構成は、開始したときの図の版に固定されています。図の編集は次の実行に適用されます。
        {edited
          ? "いまの図は、この実行の構成から変わっています。"
          : "いまの図は、この実行の構成と同じです。"}
      </p>
      <StorageBindingNote run={run} />
    </section>
  );
};

const AttackResponseFact = ({ response }: { response: AttackResponse | null }) => {
  if (response === null) {
    return <p className="fact fact-unobserved">この実行では、まだ応答を受け取っていません。</p>;
  }
  if (response.status === "accepted") {
    return (
      <p className="fact fact-observed" data-attack-outcome="accepted">
        攻撃への応答（{OBSERVATION_SOURCE_LABEL.sqs} への送信成功）：
        {ATTACK_DISPLAY_STATUS_LABEL.accepted}／確定結果は待っていません
      </p>
    );
  }
  const { result, newlyConfirmed } = response;
  return (
    <p className="fact fact-observed" data-attack-outcome={result.outcome}>
      {PLAYER_LABEL[result.playerId]}の攻撃への応答（{CONFIRMED_BY_DATABASE}）：
      {ATTACK_DISPLAY_STATUS_LABEL[result.outcome]}
      {result.outcome === "hitConfirmed" && result.decisive && "・決定打"}／確定HP{" "}
      {result.confirmedHp}／状態バージョン {result.stateVersion}
      {!newlyConfirmed && "（再送のため、保存済みの結果）"}
    </p>
  );
};

type AttackSenderProps = {
  response: AttackResponse | null;
  busy: boolean;
  onAttack: (playerId: PlayerId) => void;
};

const AttackSender = ({ response, busy, onAttack }: AttackSenderProps) => (
  <section className="run-section" aria-labelledby="attack-heading">
    <h2 id="attack-heading">攻撃を送る</h2>
    <p className="hint">
      図の「攻撃を送る」の線を通って受付に届き、受付が確定結果を待って応答します。
    </p>
    <div className="attack-buttons">
      {playerIdSchema.options.map((playerId) => (
        <button
          key={playerId}
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => onAttack(playerId)}
        >
          {PLAYER_LABEL[playerId]}として攻撃
        </button>
      ))}
    </div>
    <AttackResponseFact response={response} />
  </section>
);

const ConfirmedFact = ({ confirmed }: { confirmed: ConfirmedSnapshot | null }) => {
  if (confirmed === null) {
    return (
      <p className="fact fact-unobserved">
        未観察：確定状態を読み出せていません。前に読み出した状態は表示しません。
      </p>
    );
  }
  const { boss } = confirmed;
  return (
    <div className="fact fact-observed" data-confirmed-hp={boss.confirmedHp}>
      <p>
        確定HP {boss.confirmedHp}／状態バージョン {boss.stateVersion}
      </p>
      <p>
        「最後の一撃」：
        {boss.lastHit === null
          ? "未確定"
          : `${PLAYER_LABEL[boss.lastHit.winnerPlayerId]}（攻撃ID ${boss.lastHit.decisiveAttackId}）`}
      </p>
    </div>
  );
};

type ActiveRunPanelProps = {
  active: ActiveRun;
  current: WorldBossConfigurationSnapshot;
  busy: boolean;
  onAttack: (playerId: PlayerId) => void;
};

export const ActiveRunPanel = ({ active, current, busy, onAttack }: ActiveRunPanelProps) => (
  <>
    <RunSummary run={active.run} current={current} />
    <AttackSender response={active.lastAttackResponse} busy={busy} onAttack={onAttack} />
    <section className="run-section" aria-labelledby="confirmed-heading">
      <h2 id="confirmed-heading">確定状態（{CONFIRMED_BY_DATABASE}）</h2>
      <p className="hint">保存先を読み出した時点の状態です。攻撃のたびに読み直します。</p>
      <ConfirmedFact confirmed={active.confirmed} />
    </section>
  </>
);
