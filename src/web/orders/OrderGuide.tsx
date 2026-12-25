import { useState } from "react";
import { evaluated } from "../../domain/progress.ts";
import { ChallengeWorkbench } from "../ChallengeWorkbench.tsx";
import { WorkbenchHeader } from "../WorkbenchHeader.tsx";
import "./guide.css";

export function OrderGuide({
  onLeave,
  onNext,
}: {
  onLeave: () => void;
  onNext: (orderId: string) => void;
}) {
  const [orders, setOrders] = useState<{ orderId: string; item: string }[]>([]);
  const [lookup, setLookup] = useState("");
  const [checked, setChecked] = useState("");
  const [tried, setTried] = useState(false);
  const latest = orders.at(-1);
  const found = orders.find((order) => order.orderId === checked);
  const done = !!latest && found === latest;
  const place = () => {
    const orderId = "A-" + String(orders.length + 1).padStart(3, "0");
    setOrders([...orders, { orderId, item: "マグカップ 1個" }]);
    setLookup(orderId);
    setChecked("");
    setTried(false);
  };
  return (
    <div className="workbench orders-workbench">
      <WorkbenchHeader onLeave={onLeave} />
      <ChallengeWorkbench
        runClass="design-runs"
        grading="automatic"
        scope="basic"
        celebrate="requirements"
        environment="ready"
        progress={evaluated(
          {
            attemptId: latest?.orderId ?? "start",
            evaluatedFor: checked,
            requirements: [
              {
                id: "read-order",
                title: "保存した注文を読み出す",
                status: done ? "achieved" : checked ? "unmet" : "unobserved",
                reason: done
                  ? "注文DBから読み出した注文IDと、最後に受け付けた注文IDが一致しました。"
                  : "最後に受け付けた注文を注文IDで照会してください。",
              },
            ],
          },
          done
            ? null
            : {
                text: latest
                  ? "注文IDを確認して「注文を照会する」を押してください。"
                  : "「注文する」を押して、注文DBの件数を見てみましょう。",
              },
        )}
        brief={
          <aside className="requirement">
            <p className="eyebrow">注文入門 1 / 3</p>
            <h1 className="requirement-title">はじめての注文</h1>
            <p className="requirement-goal">
              マグカップを注文して、あとから注文内容を確かめましょう。
            </p>
            <p className="hint">
              このお手本では、Webサーバーと注文DBの動きを画面内で再現します。画面を離れると注文は消えます。
            </p>
          </aside>
        }
        design={
          <section className="order-example" aria-label="お手本の構成図">
            <h2>お手本の構成図</h2>
            <div className="example-flow" data-placed={!!latest} key={orders.length}>
              <div>
                <strong>お客さん</strong>マグカップを注文します。
              </div>
              <span>↓ 注文を送る</span>
              <div>
                <strong>
                  Webサーバー <small>EC2</small>
                </strong>
                注文にIDを付け、注文DBに保存してからお客さんにIDを返します。
              </div>
              <span>↓ 注文を書き込む</span>
              <div>
                <strong>
                  注文DB <small>RDS</small>
                </strong>
                注文内容を記録し、注文IDで検索できるようにします。<b>保存済み {orders.length}件</b>
              </div>
            </div>
          </section>
        }
        controls={
          <section className="run-section example-actions">
            <button type="button" className="primary" onClick={place}>
              {latest ? "もう1件注文する" : "注文する"}
            </button>
            {latest && (
              <>
                <p role="status">
                  注文を受け付けました。注文IDは <strong>{latest.orderId}</strong> です。
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setChecked(lookup.trim());
                    setTried(false);
                  }}
                >
                  <label className="field">
                    注文ID
                    <input value={lookup} onChange={(e) => setLookup(e.target.value)} />
                  </label>
                  <button className="quiet" disabled={!lookup.trim()}>
                    注文を照会する
                  </button>
                </form>
                {checked && (
                  <p role="status">
                    {found ? found.orderId + " " + found.item : "この注文IDは注文DBにありません。"}
                  </p>
                )}
              </>
            )}
            {done && (
              <>
                <h2>配送担当が不在だったら？</h2>
                <button className="quiet" onClick={() => setTried(true)}>
                  配送担当に直接知らせる
                </button>
                {tried && (
                  <p role="status">
                    配送担当が応答しません。注文はDBに残っていますが、配送依頼は届いていません。
                  </p>
                )}
                <button className="primary" onClick={() => onNext(latest.orderId)}>
                  第2問へ進む →
                </button>
              </>
            )}
          </section>
        }
      />
    </div>
  );
}
