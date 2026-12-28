export function OrderBrief({ audit }: { audit: boolean }) {
  return (
    <aside className="requirement" aria-label="お題の要件">
      <p className="eyebrow">注文入門 {audit ? 3 : 2} / 3 自由設計</p>
      <h1 className="requirement-title">{audit ? "監査担当にも届けよう" : "配送担当が不在の日"}</h1>
      {audit ? (
        <>
          <p className="requirement-goal">
            このお題では、配送担当が受信すると注文はキューから消えます。1回の発行で、両方の担当者に同じ注文を届けましょう。
          </p>
          <ul className="requirement-constraints">
            <li>
              監査用のキューが決まると、監査担当の受信が自動で止まります。停止中に注文を発行し、配送担当が受け取ります。
            </li>
            <li>監査担当が受信を再開し、同じ注文を受け取ります。</li>
          </ul>
          <p>Amazon SNSは、トピックに発行されたメッセージを購読先ごとに配信します。</p>
          <p className="hint">
            Webサーバーから配送先への接続を外すと、送信先を変えられます。配置したキューはそのまま使えます。
          </p>
        </>
      ) : (
        <>
          <p className="requirement-goal">
            注文DBに保存しただけでは、配送担当に依頼が届きません。不在の間に依頼を預け、戻ってから受け取れるようにしましょう。
          </p>
          <p>
            Amazon SQSは、受け取る側があとからメッセージを取り出せるように、キューに保管します。
          </p>
          <p className="hint">
            配送担当に直接知らせたときと、Webサーバーからキューに依頼を送ったときの違いを確かめましょう。
          </p>
        </>
      )}
    </aside>
  );
}
