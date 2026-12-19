import { TrashIcon } from "../design/RemoveButton.tsx";
import { ResetDiagramButton } from "../design/ResetDiagramButton.tsx";
import { buyers, methods, type Method } from "../../domain/reservation/sale.ts";

export function ApplicationDiagram({
  method,
  busy,
  onChange,
}: {
  method: Method | null;
  busy: boolean;
  onChange: (method: Method | null) => void;
}) {
  const end = method === "instant" ? 25 : 75;
  return (
    <section aria-label="申込の構成図">
      <header>
        <h2>申込の構成図</h2>
        <ResetDiagramButton disabled={busy || method === null} onReset={() => onChange(null)} />
      </header>
      <p>受付方式を選ぶと、A・B の申込が同じ受付につながります。申込は A → B の順です。</p>
      <div className="sale-path">
        <div>
          {buyers.map((b) => (
            <strong key={b}>申込者 {b}</strong>
          ))}
        </div>
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          {method && (
            <path
              d={`M0 25 Q48 25 75 ${end} H98 m-10 -5 10 5 -10 5 M0 75 Q48 75 75 ${end} H98`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          )}
        </svg>
        <div>
          {(["instant", "draw"] as const).map((m) => (
            <button
              type="button"
              key={m}
              disabled={busy}
              aria-label={m === method ? methods[m] + "の接続を構成図から削除" : methods[m]}
              title={m === method ? methods[m] + "の接続を構成図から削除" : undefined}
              aria-pressed={m === method}
              onClick={() => onChange(m === method ? null : m)}
            >
              {methods[m]}
              <small>{m === method ? <TrashIcon /> : "つなぐ"}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
