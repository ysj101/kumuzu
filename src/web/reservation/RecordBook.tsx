import { actions, type Trial, type Slot } from "../../domain/reservation/model.ts";
const describe = (s: Slot) =>
  s.state === "free"
    ? "空き"
    : s.reservation +
      " " +
      (s.state === "paid" ? "購入確定" : "予約中（" + s.expires + "秒で失効）");
export function RecordBook({ trial, names }: { trial: Trial; names: Record<string, string> }) {
  const tableName = (id = "") => (names[id] ? names[id] + " (" + id + ")" : id);
  const { history, design: d } = trial;
  const last = history.at(-1);
  if (!last) return null;
  const s = last.after;
  const conditions = [
    d.version && "版",
    d.identity && "予約ID",
    d.active && "予約中",
    d.deadline && "期限",
  ].filter(Boolean);
  return (
    <>
      <p className="sale-count">
        確定 {s.state === "paid" ? 100 : 99} 予約中 {s.state === "held" ? 1 : 0} 残り{" "}
        {s.state === "free" ? 1 : 0}
        <br />
        保存した予約枠 {describe(s)}
      </p>
      <p>
        申込 → {names.entry ?? "予約受付"} → {tableName(d.entry?.table)} ／ 決済 →{" "}
        {names.payment ?? "決済通知"} → {tableName(d.payment?.table)}
      </p>
      <p>
        照合項目 {conditions.join("・") || "なし"} ／ {trial.first}から処理
      </p>
      {last.refunds.map((b) => (
        <strong key={b}>pay-{b}-0 返金要確認</strong>
      ))}
      <h2>実行記録</h2>
      <ol className="lab-log" reversed>
        {history.toReversed().map((e, i) => (
          <li key={history.length - i}>
            <b>
              {e.time}秒 {actions[e.action]}
            </b>
            {e.notes.map((n) => (
              <div key={n}>{n}</div>
            ))}
            <small>
              処理先 {e.table} ／ 予約枠 {d.entry?.table} の版 {e.before.revision} →{" "}
              {e.after.revision}
              <br />
              {describe(e.before)} → {describe(e.after)}
            </small>
          </li>
        ))}
      </ol>
      <small>実行ID {trial.id}</small>
    </>
  );
}
