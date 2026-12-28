import { execution } from "./execution.ts";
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
    const body = { item: "マグカップ", quantity: 1 };
    const item = `${body.item} ${body.quantity}個`;
    const result = execution.simulate("注文の送信", (service) => {
      const receipt = service("EC2", "注文の受付", () =>
        server
          ? { ok: true, logDetail: `模擬 POST /orders ${JSON.stringify(body)}` }
          : { ok: false, reason: "disconnected" },
      );
      if (!receipt.ok) return receipt;
      return service("RDS", "注文の保存", () => {
        if (!database) return { ok: false, reason: "disconnected" };
        const orderId = "A-" + String(orders.length + 1).padStart(3, "0");
        setOrders([...orders, { orderId, databaseId: database.id, item }]);
        setLookup(orderId);
        return { ok: true, logDetail: `orderId=${orderId}` };
      });
    });
    if (!result.ok)
      setFailure(
        !server
          ? "注文がWebサーバーに届いていません。"
          : "Webサーバーが注文を受け付けました。保存先がないので、あとから注文を調べられません。",
      );
  }
  function lookupOrder() {
    execution.simulate("注文の照会", (service) => {
      const id = lookup.trim();
      const path = /^A-\d{3,8}$/.test(id) ? id : ":orderId";
      const receipt = service("EC2", "照会の受付", () =>
        server
          ? { ok: true, logDetail: `模擬 GET /orders/${path}` }
          : { ok: false, reason: "disconnected" },
      );
      if (!receipt.ok) return receipt;
      return service("RDS", "注文の検索", () => {
        setChecked(id);
        const match = saved.find((order) => order.orderId === id);
        if (!match) return { ok: false, reason: "notFound", logDetail: "0件" };
        return {
          ok: true,
          logDetail: `${match.item}・${match === latest ? "最新の注文" : "以前の注文"}`,
        };
      });
    });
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
                lookupOrder();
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
