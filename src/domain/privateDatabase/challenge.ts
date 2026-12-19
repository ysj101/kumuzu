import type { Challenge } from "../challenge.ts";

// お題で確かめる組のポート。要件文と、画面で最初に選ぶポートに同じ数を使う
export const CHALLENGE_PORTS: { web: number; database: number } = { web: 443, database: 5432 };

// メッセージを流さない課題なので、送信の入力例は持たない
export const privateDatabaseChallenge: Omit<Challenge, "sampleInput"> & { slug: string } = {
  slug: "private-database",
  title: "注文データベースをインターネットから隠す",
  goal: `注文画面を出す Web サーバーと、注文を保存するデータベースのサーバーを置いてください。インターネットから Web サーバーの ${CHALLENGE_PORTS.web} 番には届き、データベースのサーバーの ${CHALLENGE_PORTS.database} 番には届かないようにします。Web サーバーからデータベースのサーバーの ${CHALLENGE_PORTS.database} 番には届くようにしてください。`,
  constraints: [
    "サーバーは EC2 インスタンスで動かす",
    "インターネットとの出入りは、VPC に付けたインターネットゲートウェイを通る",
  ],
  followUp: `保守のため、データベースのサーバーと同じサブネットに管理画面のサーバーを足し、インターネットから管理画面の ${CHALLENGE_PORTS.web} 番に届くようにしたい。インターネットからデータベースの ${CHALLENGE_PORTS.database} 番には届かないままにしてください。`,
};
