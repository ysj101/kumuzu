import { ordersChallenge } from "./orders/challenge.ts";

export { WORLD_BOSS_CHALLENGE, WORLD_BOSS_SUMMARY } from "./worldBoss/challenge.ts";
// 送信の入力例を持たず、注文配送の設計画面でも開かないので、BUILTIN_CHALLENGES には入れない。入口には専用の行で出す
export { privateDatabaseChallenge } from "./privateDatabase/challenge.ts";

export { reservationChallenge } from "./reservation/challenge.ts";
export { ordersChallenge };

export const BUILTIN_CHALLENGES = [ordersChallenge];
