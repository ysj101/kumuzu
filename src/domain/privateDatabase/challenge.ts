import type { Challenge } from "../challenge.ts";

// お題で確かめる組のポート。要件文と、画面で最初に選ぶポートに同じ数を使う
export const CHALLENGE_PORTS: { web: number; database: number } = { web: 443, database: 5432 };

// メッセージを流さない課題なので、送信の入力例は持たない
export const privateDatabaseChallenge = {
  slug: "private-database",
  title: "注文データベースをインターネットから隠す",
  goal: "注文画面を表示する Web サーバーと、注文を保存するデータベース（DB）サーバーを配置してください。",
  routes: [
    ["インターネット → Web", `${CHALLENGE_PORTS.web} 番に接続できる`],
    ["インターネット → DB", `${CHALLENGE_PORTS.database} 番に接続できない`],
    ["Web → DB", `${CHALLENGE_PORTS.database} 番に接続できる`],
  ],
  constraints: [
    "各サーバーは EC2 インスタンスで動かす",
    "インターネットとの通信には、VPC に接続したインターネットゲートウェイを使う",
  ],
  followUp: `保守のため、DB と同じサブネットに管理画面のサーバーを追加したい。
インターネットから管理画面の ${CHALLENGE_PORTS.web} 番には接続できるようにしたい。
DB の ${CHALLENGE_PORTS.database} 番には、引き続きインターネットから接続できないようにしてください。`,
} satisfies Omit<Challenge, "sampleInput"> & { slug: string; routes: [string, string][] };
