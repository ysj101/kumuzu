import { useState } from "react";
import type { Assessment } from "../../domain/assessment.ts";
import type { DiagramNode } from "../../domain/orders/diagram.ts";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";
import "./guide.css";

export function OrderGuide() {
  return (
    <aside className="requirement" aria-label="お題の要件">
      <p className="eyebrow">注文入門 1 / 3</p>
      <h1 className="requirement-title">はじめての注文</h1>
      <p className="requirement-goal">マグカップの注文を保存して、注文IDで内容を確かめましょう。</p>
      <details open className="order-example">
        <summary>お手本の構成図</summary>
        <section aria-label="お手本の構成図" className="example-flow">
          <strong>お客さん</strong>
          <span>↓ 注文する</span>
          <div>
            <ServiceGlyph kind="ec2" sizePx={34} />
            <strong>
              EC2<small>Webサーバー</small>
            </strong>
          </div>
          <span>↓ 注文を保存する</span>
          <div>
            <ServiceGlyph kind="rds" sizePx={34} />
            <strong>
              RDS<small>注文DB</small>
            </strong>
          </div>
        </section>
      </details>
      <p>
        アイコンをクリックするか、構成図にドラッグして配置します。線を引くには「つなぐ」を押してから、相手の「ここへつなぐ」を押します。
      </p>
      <p className="hint">途中でも「注文する」を試せます。EC2とRDSの動きは画面内で再現します。</p>
    </aside>
  );
}

type Order = { orderId: string; databaseId: string; item: string };
export function useOrderStore(server: DiagramNode | undefined, database: DiagramNode | undefined) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [lookup, setLookup] = useState("");
  const [checked, setChecked] = useState("");
  const [failure, setFailure] = useState("");
  const saved = orders.filter((o) => o.databaseId === database?.id);
  const latest = saved.at(-1);
  const found = saved.find((o) => o.orderId === checked);
  const done = !!latest && latest === found;
  const next = !server
    ? "お客さんの「注文する」とWebサーバーをつなぎましょう。"
    : !database
      ? "Webサーバーから注文を保存できるようにしましょう。"
      : !latest
        ? "「注文する」を押して、注文を保存しましょう。"
        : "最後に受け付けた注文IDで「注文を照会する」を押しましょう。";
  const assessment: Assessment = {
    id: "read-order",
    title: "保存した注文を読み出す",
    status: done ? "achieved" : failure || checked ? "unmet" : "unobserved",
    reason: done ? "最後に保存した注文と、読み出した注文のIDが一致しました。" : failure || next,
  };
  function clearResult() {
    setLookup("");
    setChecked("");
    setFailure("");
  }
  function place() {
    clearResult();
    if (!server) {
      setFailure("注文がWebサーバーに届いていません。");
      return;
    }
    if (!database) {
      setFailure(
        "Webサーバーが注文を受け付けました。保存先がないので、あとから注文を調べられません。",
      );
      return;
    }
    const orderId = "A-" + String(orders.length + 1).padStart(3, "0");
    setOrders([...orders, { orderId, databaseId: database.id, item: "マグカップ 1個" }]);
    setLookup(orderId);
  }
  return {
    assessment,
    next,
    latest,
    done,
    clearResult,
    reset: () => {
      clearResult();
      setOrders([]);
    },
    controls: (
      <section className="run-section example-actions">
        <h2>注文を試す</h2>
        <button className="primary" onClick={place}>
          {latest ? "もう1件注文する" : "注文する"}
        </button>
        {failure && <p role="status">{failure}</p>}
        {latest && (
          <>
            <p role="status">
              注文を受け付けました。注文IDは <strong>{latest.orderId}</strong> です。
            </p>
            <p>
              {database?.label} に保存済み {saved.length}件
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setChecked(lookup.trim());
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
      </section>
    ),
  };
}
