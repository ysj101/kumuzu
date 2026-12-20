import type { Assessment, AssessmentStatus } from "../assessment.ts";
import { confirmedSnapshotSchema, type ConfirmedSnapshot } from "./bossState.ts";
import { latestConfirmedObservationOf } from "./confirmedObservation.ts";
import type { ExperimentStep } from "./experimentProcedure.ts";
import { observationLogSchema, type ObservationEvent } from "./observationEvent.ts";
import type { WorldBossRun } from "./run.ts";
import { executionOfRun } from "./stepApplicability.ts";
import { terminalReadingOf } from "./terminalDisplayLog.ts";

export type WorldBossAssessmentKind = "free" | "queued" | "race" | "E1" | "E2" | "E3" | "E4";
export type AssessmentRecord = {
  observations: ObservationEvent[];
  executedSteps: ExperimentStep[];
};

export const WORLD_BOSS_CRITERIA: Record<WorldBossAssessmentKind, string> = {
  free: "最新のDBと両端末でHPが0になる。\n決定打は1件だけで、勝者と攻撃IDが決定打の記録と一致する",
  queued:
    "HP 1で集計を止める。攻撃は受付済みで、DBではまだ確定していないことを確認する。\n同じ実行で集計を再開すると、その攻撃が決定打になる",
  race: "HP 1で2人の攻撃を同時に解放する。\n一方が決定打になり、もう一方はその決定打を参照して不成立になる。どちらが勝ってもよい",
  E1: "初期HP 3からアオイの攻撃1件だけが命中し、最新のDBと両端末がHP 2になる",
  E2: "HP 1でアオイが攻撃ボタンを押し、受付前に攻撃を保留する。\n次にレンが攻撃ボタンを押し、決定打を放つ。\nそのあとでアオイの攻撃を解放すると、不成立になる",
  E3: "HP 3で集計を止め、攻撃が受付済みでDBでは未確定だと確認する。\n再開後、その攻撃1件だけでHPが2になる",
  E4: "通知の保留中は、アオイの端末ではHP 1、レンの端末とDBではHP 0になる。\n通知を解放すると全てHP 0になり、決定打はレンのまま変わらない",
};

export const winnerMatches = (snapshot: ConfirmedSnapshot): boolean => {
  const decisive = snapshot.attackResults.filter((r) => r.outcome === "hitConfirmed" && r.decisive);
  const hit = decisive[0];
  return (
    snapshot.boss.confirmedHp === 0 &&
    decisive.length === 1 &&
    snapshot.boss.lastHit?.decisiveAttackId === hit?.attackId &&
    snapshot.boss.lastHit?.winnerPlayerId === hit?.playerId
  );
};

export const assessWorldBoss = (
  run: WorldBossRun,
  record: AssessmentRecord | null,
  kind: WorldBossAssessmentKind,
): Assessment => {
  const result = (status: AssessmentStatus, reason: string, nextAction?: string): Assessment => ({
    id: `world-boss-${kind}`,
    title: WORLD_BOSS_CRITERIA[kind],
    status,
    reason,
    ...(nextAction ? { nextAction } : {}),
  });
  const missing = (reason: string) =>
    result("unobserved", reason, "同じ実行で必要な操作を行い、確定状態を観察してください。");
  const mismatch = (reason: string) =>
    result("unmet", reason, "観測履歴と構成を確認し、条件をそろえて新しく実行してください。");
  const execution = executionOfRun(run.configuration);
  if (!execution) return missing("実行開始時の構成を解決できません。");
  if ((kind === "queued" || kind === "E3") && execution.mode !== "async")
    return result(
      "out-of-scope",
      "同期構成では集計の停止・再開を適用できません。",
      "キューと集計ワーカーを通す構成で実行してください。",
    );
  if (kind === "E4" && execution.display.method !== "notification")
    return result(
      "out-of-scope",
      "この実行は通知で表示を作る構成ではありません。",
      "通知表示の参照構成でE4を実行してください。",
    );
  if (!record) return missing("この実行の観測記録を読み出していません。");
  const parsed = observationLogSchema.safeParse(record.observations);
  if (!parsed.success || record.observations.some((e) => e.runId !== run.runId))
    return missing("実行IDまたは観測番号が一致しない記録は使えません。");
  const events = record.observations.toSorted((a, b) => a.sequence - b.sequence);
  const read = latestConfirmedObservationOf(events);
  if (read.status !== "observed")
    return missing(
      read.status === "readFailed" ? `最新のDB読出しに失敗：${read.reason}` : "DBは未読です。",
    );
  if (read.laterObservationCount !== 0)
    return missing("DB読出し後に操作があり、確定状態が古くなっています。");
  const snapshot = read.confirmed;
  if (!confirmedSnapshotSchema.safeParse(snapshot).success)
    return mismatch("勝者と決定打の記録が一致しません。");
  const { boss, attackResults: results } = snapshot;
  const observed = events.filter((e) => e.outcome.status === "observed");
  const presses = observed.filter((e) => e.point === "pressed");
  const point = (name: ObservationEvent["point"], attackId?: string) =>
    observed.find((e) => e.point === name && (attackId === undefined || e.attackId === attackId));
  const confirmationMatches = (attackId: string) => {
    const confirmation = point("confirmed", attackId);
    const saved = results.find((r) => r.attackId === attackId);
    if (
      !confirmation ||
      confirmation.point !== "confirmed" ||
      confirmation.outcome.status !== "observed" ||
      !saved
    )
      return false;
    const value = confirmation.outcome.response;
    return (
      confirmation.terminalPlayerId === saved.playerId &&
      value.attackId === saved.attackId &&
      value.playerId === saved.playerId &&
      value.damage === saved.damage &&
      value.confirmedHp === saved.confirmedHp &&
      value.stateVersion === saved.stateVersion &&
      (value.outcome === "hitConfirmed" && saved.outcome === "hitConfirmed"
        ? value.decisive === saved.decisive
        : value.outcome === "rejectedAfterDefeat" &&
          saved.outcome === "rejectedAfterDefeat" &&
          value.decisiveAttackId === saved.decisiveAttackId)
    );
  };
  const players = ["aoi", "ren"] as const;
  const terminalsAt = (sequence: number) =>
    players.map((player) =>
      terminalReadingOf(
        run.initialHp,
        events.filter((e) => e.sequence <= sequence),
        player,
      ),
    );
  const displaysMatch = (hp: number) => {
    const terminals = terminalsAt(Infinity);
    if (terminals.some((t) => t.failedRefresh || t.reflectedAtSequence === null))
      return missing("両端末の表示を正常に観察できていません。");
    if (
      terminals.some(
        (t) => t.display.displayedHp !== hp || t.display.lastReceivedVersion !== boss.stateVersion,
      )
    )
      return result(
        "unmet",
        "DBと両端末のHPまたは状態バージョンが一致していません。",
        "両端末で「表示を更新」を押すか、保留した通知を解放してください。",
      );
    return null;
  };
  const finish = (valid: boolean, reason: string) =>
    valid
      ? result("achieved", `${reason}\n実行 ${run.runId}\nDB観測 #${read.sequence}`)
      : mismatch(reason);
  if (kind === "free") {
    if (boss.confirmedHp !== 0)
      return missing("討伐前です。HP 0になった後で確定状態を観察してください。");
    return (
      displaysMatch(0) ??
      finish(
        winnerMatches(snapshot),
        "DBと両端末のHPを比べました。\n決定打が1件だけか、勝者の記録と合うかも確認しました。",
      )
    );
  }
  const initialHp = kind === "E1" || kind === "E3" ? 3 : 1;
  if (run.initialHp !== initialHp) return mismatch(`初期HPは ${initialHp} が必要です。`);
  if (kind === "E1") {
    if (!presses.length || !results.length)
      return missing("アオイが攻撃ボタンを押してから攻撃が確定するまでの記録がそろっていません。");
    const hit = results[0];
    const press = presses[0];
    if (!press) return missing("アオイが攻撃ボタンを押した記録がありません。");
    if (!point("confirmed", press.attackId)) return missing("命中確定の観測がありません。");
    return (
      displaysMatch(2) ??
      finish(
        presses.length === 1 &&
          presses[0]?.terminalPlayerId === "aoi" &&
          confirmationMatches(presses[0].attackId) &&
          results.length === 1 &&
          hit?.playerId === "aoi" &&
          hit.attackId === presses[0]?.attackId &&
          hit.outcome === "hitConfirmed" &&
          !hit.decisive &&
          hit.damage === 1 &&
          hit.confirmedHp === 2 &&
          boss.confirmedHp === 2 &&
          boss.stateVersion === 1 &&
          boss.lastHit === null,
        "アオイ1件の命中とDB・両端末HP 2を照合しました。",
      )
    );
  }
  if (kind === "queued" || kind === "E3") {
    const stop = point("workerStopped");
    const resume = point("workerResumed");
    if (!stop || !resume) return missing("集計停止と再開の観測が必要です。");
    const paused = events.find(
      (e) =>
        e.point === "confirmedStateRead" &&
        e.sequence > stop.sequence &&
        e.sequence < resume.sequence &&
        e.outcome.status === "observed",
    );
    if (!paused || paused.point !== "confirmedStateRead" || paused.outcome.status !== "observed")
      return missing("集計停止中のDB読出しがありません。");
    const press = presses[0];
    if (!press) return missing("攻撃の記録がありません。");
    const accepted = point("accepted", press.attackId ?? undefined);
    const enqueued = point("enqueued", press.attackId ?? undefined);
    const pendingDisplay = terminalReadingOf(
      initialHp,
      events.filter((e) => e.sequence <= paused.sequence),
      press.terminalPlayerId,
    );
    const hit = results[0];
    const confirmation = point("confirmed", press.attackId ?? undefined);
    if (!accepted || !enqueued || !confirmation || !hit)
      return missing("同じ攻撃の受付・キュー登録・確定の証拠が不足しています。");
    return finish(
      presses.length === 1 &&
        results.length === 1 &&
        press.terminalPlayerId === "aoi" &&
        stop.sequence < press.sequence &&
        press.sequence < accepted.sequence &&
        accepted.sequence < paused.sequence &&
        accepted.terminalPlayerId === press.terminalPlayerId &&
        enqueued.terminalPlayerId === press.terminalPlayerId &&
        accepted.sequence < enqueued.sequence &&
        enqueued.sequence < paused.sequence &&
        resume.sequence < confirmation.sequence &&
        confirmation.sequence < read.sequence &&
        confirmationMatches(press.attackId) &&
        !observed.some(
          (e) =>
            e.point === "workerResumed" &&
            e.sequence > stop.sequence &&
            e.sequence < paused.sequence,
        ) &&
        paused.outcome.response.boss.confirmedHp === initialHp &&
        paused.outcome.response.boss.stateVersion === 0 &&
        paused.outcome.response.boss.lastHit === null &&
        paused.outcome.response.attackResults.length === 0 &&
        pendingDisplay.failedRefresh === null &&
        pendingDisplay.display.attacks.some(
          (a) => a.attackId === press.attackId && a.status === "accepted",
        ) &&
        hit.attackId === press.attackId &&
        hit.playerId === "aoi" &&
        hit.outcome === "hitConfirmed" &&
        hit.damage === 1 &&
        hit.confirmedHp === initialHp - 1 &&
        boss.confirmedHp === initialHp - 1 &&
        boss.stateVersion === 1 &&
        (kind === "queued" ? winnerMatches(snapshot) : !hit.decisive && boss.lastHit === null),
      `停止中のHP ${initialHp}と受付済み、再開後の同じ攻撃1件によるHP ${initialHp - 1}を照合しました。`,
    );
  }
  if (kind === "race" || kind === "E2") {
    if (results.length < 2 || presses.length < 2) return missing("2人の押下と確定結果が必要です。");
    const aoi = presses.find((e) => e.terminalPlayerId === "aoi");
    const ren = presses.find((e) => e.terminalPlayerId === "ren");
    if (!aoi || !ren) return mismatch("アオイとレンの攻撃が各1件必要です。");
    const ids = [aoi.attackId, ren.attackId];
    const rejected = results.find((r) => r.outcome === "rejectedAfterDefeat");
    const fatal = results.find((r) => r.outcome === "hitConfirmed" && r.decisive);
    const releases = ids.map((id) => point("released", id ?? undefined));
    const confirmations = ids.map((id) => point("confirmed", id ?? undefined));
    if (confirmations.some((e) => !e)) return missing("両攻撃の確定の観測が不足しています。");
    if (kind === "race" && releases.some((e) => !e))
      return missing("両攻撃の解放の観測が不足しています。");
    let ordered = false;
    if (kind === "race") {
      const together = record.executedSteps.some(
        (s) =>
          s.action === "releaseTogether" &&
          s.attackIds.length === 2 &&
          ids.every((id) => id !== null && s.attackIds.includes(id)),
      );
      if (!together) return missing("同時解放を実行した証拠がありません。");
      ordered = ids.every((id) => {
        const hold = point("held", id ?? undefined);
        const release = point("released", id ?? undefined);
        const acceptance = point("accepted", id ?? undefined);
        if (!hold || !release || !acceptance) return false;
        const confirmation = point("confirmed", id ?? undefined);
        return (
          !!confirmation &&
          hold.sequence < release.sequence &&
          Math.max(...releases.flatMap((e) => (e ? [e.sequence] : []))) < acceptance.sequence &&
          acceptance.sequence < confirmation.sequence
        );
      });
    } else {
      const hold = point("held", aoi.attackId ?? undefined);
      const release = point("released", aoi.attackId ?? undefined);
      const renConfirmed = point("confirmed", ren.attackId ?? undefined);
      const aoiAccepted = point("accepted", aoi.attackId ?? undefined);
      if (!hold || !release || !renConfirmed || !aoiAccepted)
        return missing("アオイの受付前保留・解放とレンの確定の証拠が不足しています。");
      const renAccepted = point("accepted", ren.attackId);
      const aoiConfirmed = point("confirmed", aoi.attackId);
      if (!renAccepted || !aoiConfirmed) return missing("両攻撃の受付・確定が未観察です。");
      ordered =
        aoi.sequence < hold.sequence &&
        hold.sequence < ren.sequence &&
        ren.sequence < renAccepted.sequence &&
        renAccepted.sequence < renConfirmed.sequence &&
        renConfirmed.sequence < release.sequence &&
        release.sequence < aoiAccepted.sequence &&
        aoiAccepted.sequence < aoiConfirmed.sequence &&
        snapshot.boss.lastHit?.winnerPlayerId === "ren";
    }
    return finish(
      ordered &&
        presses.length === 2 &&
        results.length === 2 &&
        winnerMatches(snapshot) &&
        boss.stateVersion === 1 &&
        results.every(
          (r) =>
            ids.includes(r.attackId) &&
            r.damage === 1 &&
            r.stateVersion === 1 &&
            confirmationMatches(r.attackId),
        ) &&
        fatal?.attackId !== rejected?.attackId &&
        rejected?.outcome === "rejectedAfterDefeat" &&
        rejected.decisiveAttackId === fatal?.attackId &&
        results.every((r) =>
          presses.some((p) => p.attackId === r.attackId && p.terminalPlayerId === r.playerId),
        ),
      "解放順序と唯一の決定打、それを参照する不成立を照合しました。",
    );
  }
  const hold = point("notificationHoldArmed");
  const held = point("notificationHeld");
  const release = point("notificationReleased");
  if (!hold || !held || !release) return missing("通知の保留・滞留・解放の証拠が不足しています。");
  const before = events.find(
    (e) =>
      e.point === "confirmedStateRead" &&
      e.sequence > held.sequence &&
      e.sequence < release.sequence &&
      e.outcome.status === "observed",
  );
  if (
    !before ||
    before.point !== "confirmedStateRead" ||
    before.outcome.status !== "observed" ||
    read.sequence <= release.sequence
  )
    return missing("通知解放の前後それぞれのDB読出しが必要です。");
  const priorTerminals = terminalsAt(before.sequence);
  const ren = presses.find((e) => e.terminalPlayerId === "ren");
  return (
    displaysMatch(0) ??
    finish(
      hold.terminalPlayerId === "aoi" &&
        held.terminalPlayerId === "aoi" &&
        release.terminalPlayerId === "aoi" &&
        !!ren &&
        presses.length === 1 &&
        hold.sequence < ren.sequence &&
        ren.sequence < held.sequence &&
        held.sequence < release.sequence &&
        priorTerminals.every((t) => !t.failedRefresh) &&
        priorTerminals[0]?.display.displayedHp === 1 &&
        priorTerminals[1]?.display.displayedHp === 0 &&
        priorTerminals[1]?.display.lastReceivedVersion ===
          before.outcome.response.boss.stateVersion &&
        winnerMatches(before.outcome.response) &&
        winnerMatches(snapshot) &&
        results.length === 1 &&
        boss.lastHit?.winnerPlayerId === "ren" &&
        boss.lastHit.decisiveAttackId === ren.attackId &&
        before.outcome.response.boss.lastHit?.decisiveAttackId === boss.lastHit.decisiveAttackId &&
        boss.stateVersion === before.outcome.response.boss.stateVersion,
      "通知の保留中にアオイの表示だけが遅れたかを調べました。\n解放後にHPがそろい、決定打がレンのままかも確認しました。",
    )
  );
};
