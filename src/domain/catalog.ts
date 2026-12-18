import { ordersChallenge } from "./orders/challenge.ts";

export { WORLD_BOSS_CHALLENGE, WORLD_BOSS_SUMMARY } from "./worldBoss/challenge.ts";
// 構成の反映と観察がまだ無いので、お題の一覧（BUILTIN_CHALLENGES）には入れない
export { privateDatabaseChallenge } from "./privateDatabase/challenge.ts";

export { ordersChallenge };

export const BUILTIN_CHALLENGES = [ordersChallenge];
