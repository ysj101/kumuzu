import {
  initial,
  removeTable,
  roles,
  type Diagram,
  type Role,
} from "../../domain/reservation/model.ts";
import { ResetDiagramButton } from "../design/ResetDiagramButton.tsx";
import { TrashIcon } from "../design/RemoveButton.tsx";
const fields = {
  version: "読み取った版と一致する",
  identity: "通知と予約のIDが一致する",
  active: "予約中である",
  deadline: "予約期限を過ぎていない（期限ちょうどは失効）",
};
const names = { entry: "予約受付", payment: "決済通知" };
export function Design({
  value: d,
  onChange,
  busy,
}: {
  value: Diagram;
  onChange: (d: Diagram) => void;
  busy: boolean;
}) {
  const available = (["T1", "T2", "T3"] as const).find((t) => !d.tables.includes(t));
  function lane(role: Role) {
    const name = names[role],
      node = d[role];
    const source = role === "entry" ? "申込者 A・B" : "決済サービス";
    return (
      <div className="lab-lane" key={role}>
        <header>
          <strong>{source}</strong>
          {node ? (
            <button
              aria-pressed={node.linked}
              onClick={() => onChange({ ...d, [role]: { ...node, linked: !node.linked } })}
            >
              {source}
              {node.linked ? "の接続を外す" : "をつなぐ"}
            </button>
          ) : (
            <button onClick={() => onChange({ ...d, [role]: { linked: false, table: "" } })}>
              ＋ Lambda（{name}）
            </button>
          )}
        </header>
        {node && (
          <>
            <div className="lab-line">{node.linked ? "↓" : "┆ 未接続"}</div>
            <div className="lab-function">
              <header>
                <b>λ　Lambda（{name}）</b>
                <button
                  aria-label={name + "を削除"}
                  onClick={() =>
                    onChange(
                      role === "entry"
                        ? { ...d, entry: null, version: false }
                        : { ...d, payment: null, identity: false, active: false, deadline: false },
                    )
                  }
                >
                  <TrashIcon />
                </button>
              </header>
              <p>書き込みを許可する条件（すべて満たす場合）</p>
              {(["version", "identity", "active", "deadline"] as const)
                .filter((k) => (role === "entry") === (k === "version"))
                .map((k) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      checked={d[k]}
                      onChange={() => onChange({ ...d, [k]: !d[k] })}
                    />
                    {fields[k]}
                  </label>
                ))}
            </div>
            <label>
              ↓ {name}の接続先{" "}
              <select
                value={node.table}
                onChange={(e) => onChange({ ...d, [role]: { ...node, table: e.target.value } })}
              >
                <option value="">未接続</option>
                {d.tables.map((t) => (
                  <option key={t} value={t}>
                    DynamoDB {t}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
    );
  }
  return (
    <>
      <header>
        <h2>予約の構成図</h2>
        <ResetDiagramButton
          disabled={busy || (!d.entry && !d.payment && !d.tables.length)}
          onReset={() => onChange(initial)}
        />
      </header>
      <p>Lambdaを置き、入力と保存先をつなぎます。条件を選ばなければ、そのまま書き込みます。</p>
      <fieldset className="lab-parts" disabled={busy}>
        <button
          disabled={!available}
          onClick={() => available && onChange({ ...d, tables: [...d.tables, available] })}
        >
          ＋ DynamoDB テーブル
        </button>
        {d.tables.map((t) => (
          <button
            className="lab-db"
            key={t}
            aria-label={t + "を削除"}
            onClick={() => onChange(removeTable(d, t))}
          >
            {t} <TrashIcon />
          </button>
        ))}
        {roles.map(lane)}
      </fieldset>
    </>
  );
}
