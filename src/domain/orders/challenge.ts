import type { Challenge } from "../challenge.ts";
export const ordersChallenge: Challenge & { slug: string } = {
  slug: "orders",
  title: "注文を配送担当に知らせる",
  goal: "注文を受け付けたら、配送担当に知らせてください。",
  constraints: [
    "注文は注文 ID 付きのイベントとして 1 件ずつ流れてくる",
    "配送担当は、自分の都合のよいときに注文を受け取る",
  ],
  followUp:
    "同じ注文を監査担当にも渡したい。\n監査の処理を止めている間も、配送担当は注文を受け取りたい。",
  sampleInput: '{"orderId":"A-001"}',
};
