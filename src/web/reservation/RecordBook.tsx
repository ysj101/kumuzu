import {
  actions,
  type Trial,
  type Slot,
  type Action,
  other,
} from "../../domain/reservation/model.ts";
import { RunDetails } from "../Execution.tsx";

function describe(s: Slot) {
  if (s.state === "free") return "空き";
  return (
    s.reservation + " " + (s.state === "paid" ? "購入確定" : "予約中（" + s.expires + "秒で失効）")
  );
}

export function actionLabel(a: Action, run: Trial | null) {
  const last = run?.history.at(-1);
  if (!run || !last) return actions[a];
  const first = run.first;
  const reassigned = run.history.some((s) => s.action === "next");
  switch (a) {
    case "race":
      return actions.race;
    case "pay":
      return (reassigned ? 20 : 10) + "秒 " + last.after.owner + "の決済成功を通知";
    case "fail":
      return "10秒 " + first + "の決済失敗を通知";
    case "resend":
      return "5秒 " + first + "の申込を再送";
    case "expire":
      return "15秒 " + first + "の予約を解放";
    case "next":
      return "16秒 " + other(first) + "が予約";
    case "early":
      return "18秒 " + first + "の決済成功を通知";
    case "late":
      return "30秒 " + first + "の決済成功を通知";
    case "boundary":
      return "15秒 解放前に" + first + "の決済成功を通知";
    case "duplicate":
      return last.time + "秒 同じ決済通知を再送（" + last.paymentId + "）";
  }
}

export function SaleState({ trial }: { trial: Trial }) {
  const last = trial.history.at(-1);
  if (!last) return null;
  const s = last.after;
  return (
    <div className="sale-count">
      <strong>
        {last.time}秒時点 {describe(s)}
      </strong>
      <div>
        確定 {s.state === "paid" ? 100 : 99} 予約中 {s.state === "held" ? 1 : 0} 残り{" "}
        {s.state === "free" ? 1 : 0}
      </div>
      {last.action === "race" ? (
        <span>
          {last.accepted.length}人に予約成功を返しました。
          {last.accepted.length === 1
            ? trial.first +
              "さんが先に予約したため、" +
              other(trial.first) +
              "さんの書き込みを拒否しました。"
            : "先の予約が上書きされ、保存先には1件だけ残りました。"}
        </span>
      ) : (
        <span>
          {last.result === "missing"
            ? "決済通知の送信先 " + last.table + " に予約が見つかりません。"
            : last.result === "rejected"
              ? last.action === "late" && s.state === "paid"
                ? trial.first + "の通知を受けても、" + s.owner + "の購入記録は変わりませんでした。"
                : "照合条件に合わないため、購入を確定しませんでした。"
              : last.notes.at(-1)}
        </span>
      )}
      {last.accepted.length === 1 && (
        <p>
          {!last.startedPaymentId
            ? "決済は始まっていません。"
            : trial.design.payment?.linked
              ? "決済開始 " + last.startedPaymentId
              : "決済 " + last.startedPaymentId + " の通知先が未接続です。"}
        </p>
      )}
      {last.refunds.map((b) => (
        <strong key={b}>pay-{b}-0 返金要確認</strong>
      ))}
    </div>
  );
}

export function RecordBook({ trial, names }: { trial: Trial; names: Record<string, string> }) {
  const tableName = (id = "") => (names[id] ? names[id] + " (" + id + ")" : id);
  const { history, design: d } = trial;
  const last = history.at(-1);
  if (!last) return null;
  const conditions = [
    d.version && "バージョン番号",
    d.identity && "予約ID",
    d.active && "予約中",
    d.deadline && "期限",
  ].filter(Boolean);
  return (
    <>
      <h2>申込から購入まで</h2>
      <ol className="lab-log">
        {history.map((e, i) => (
          <li key={i}>
            <b>
              {e.time}秒 {actions[e.action]}
            </b>
            {e.writes ? (
              <>
                <p>
                  申込者 → {names.entry ?? "予約受付"} → {tableName(e.table)}
                </p>
                <p>2人とも「残り1個」と読み取り、{trial.first}さんから順に書き込みを試みました。</p>
                {e.writes.map((w, index) => (
                  <div key={w.buyer} className="sale-write">
                    <strong>
                      {index + 1}. {w.buyer}-01 → {w.ok ? "予約成功" : "予約できず"}
                    </strong>
                    <p>
                      {w.ok
                        ? index === 0
                          ? "空き枠に予約を保存しました。"
                          : "読み取り後の更新を確認せず、先の予約を上書きしました。"
                        : "読み取ったバージョン番号は" +
                          w.read +
                          "、書き込む時点では" +
                          w.saved.revision +
                          "でした。番号が違うため、書き込みを拒否しました。"}
                    </p>
                    <small>
                      保存先 {tableName(e.table)} ／ バージョン番号 {w.saved.revision} ／ 予約{" "}
                      {w.saved.reservation}
                    </small>
                  </div>
                ))}
                <div className="sale-lock">
                  <strong>楽観ロックとは？</strong>
                  <p>
                    在庫データを更新するたびに、バージョン番号が増えます。読み取ったときと書き込むときの番号が同じ場合だけ更新する仕組みを、楽観ロックと呼びます。
                  </p>
                  {d.version && e.writes[0]?.ok && e.writes[1]?.ok === false ? (
                    <p>
                      今回は{e.writes[0].buyer}さんの予約で番号が{e.writes[0].read}から
                      {e.writes[0].saved.revision}に変わりました。{e.writes[1].buyer}
                      さんが読み取った番号は{e.writes[1].read}だったため、{e.writes[0].buyer}
                      さんの予約が守られました。
                    </p>
                  ) : (
                    !d.version &&
                    e.accepted.length > 1 && (
                      <p>
                        今回は楽観ロックを使わなかったため、{other(trial.first)}さんの予約が
                        {trial.first}さんの予約を上書きしました。
                      </p>
                    )
                  )}
                </div>
                {e.accepted.length > 1 && (
                  <p className="fact-failed">
                    確定済みの99個に2人の予約を加えると、101個分になります。
                  </p>
                )}
              </>
            ) : (
              <>
                {e.paymentId && (
                  <p>
                    決済サービス → {names.payment ?? "決済通知"} → {tableName(e.table)}
                    <br />
                    決済 {e.paymentId}（予約 {e.paymentId.slice(4)}）
                  </p>
                )}
                {e.notes.map((n, j) => (
                  <div key={j}>{n}</div>
                ))}
              </>
            )}
            {e.accepted.length === 1 && (
              <p>
                {e.after.owner}の予約 {e.after.reservation} を受け付けました。
                {e.startedPaymentId
                  ? e.after.owner +
                    "が決済サービスで決済 " +
                    e.startedPaymentId +
                    " を開始しました。"
                  : "申込者と決済サービスがつながっていないため、決済を開始できません。"}
              </p>
            )}
            <small>
              {tableName(d.entry?.table)} {describe(e.before)} → {describe(e.after)}
            </small>
          </li>
        ))}
      </ol>
      <RunDetails title="接続先と照合条件">
        <p>
          申込者 → {names.entry ?? "予約受付"} → {tableName(d.entry?.table)}
        </p>
        <p>申込者 → 決済サービス{!d.checkout && "（未接続）"}</p>
        <p>
          決済サービス → {names.payment ?? "決済通知"}
          {!d.payment?.linked && "（未接続）"} → {tableName(d.payment?.table)}
        </p>
        <p>照合項目 {conditions.join("・") || "なし"}</p>
        <small>実行ID {trial.id}</small>
      </RunDetails>
    </>
  );
}
