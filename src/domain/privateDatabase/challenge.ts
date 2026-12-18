import type { Challenge } from "../challenge.ts";

// メッセージを流さない課題なので、送信の入力例は持たない
export const privateDatabaseChallenge: Omit<Challenge, "sampleInput"> & { slug: string } = {
  slug: "private-database",
  title: "注文データベースをインターネットから隠す",
  goal: "注文画面を出す Web サーバーと、注文を保存するデータベースのサーバーを置いてください。Web サーバーにはインターネットから届くように、データベースのサーバーには届かないようにします。",
  constraints: [
    "サーバーは EC2 インスタンスで動かす",
    "インターネットとの出入りは、VPC に付けたインターネットゲートウェイを通る",
  ],
  followUp:
    "保守のため、データベースのサーバーと同じサブネットに管理画面のサーバーを足し、インターネットから開けるようにしたい。データベースには届かないままにしてください。",
};
