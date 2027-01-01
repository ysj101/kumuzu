import {
  BUILTIN_CHALLENGES,
  reservationChallenge,
  privateDatabaseChallenge,
} from "../domain/catalog.ts";
import { challengeFromPastedText, type Challenge } from "../domain/challenge.ts";

export type Screen =
  | { screen: "festival" }
  | { screen: "reservation" }
  | { screen: "picker" }
  | { screen: "catalog" }
  | { screen: "ordersGuide" }
  | { screen: "ordersLesson"; followUp: boolean }
  | { screen: "design"; challenge: Challenge; followUp: boolean }
  | { screen: "worldBoss"; advanced: boolean }
  | { screen: "privateDatabase" };

const festival = "challenges/festival/";
const catalog = "challenges/";
const guide = "challenges/orders/guide/";
const delivery = guide + "delivery/";
const audit = guide + "audit/";
const boss = "challenges/world-boss/";
const bossDesign = boss + "design/";
const custom = "challenges/custom/";
const builtinPath = (slug: string, followUp = false) =>
  `challenges/${slug}/${followUp ? "follow-up/" : ""}`;
const reservation = builtinPath(reservationChallenge.slug);
const privateDatabase = builtinPath(privateDatabaseChallenge.slug);

// 静的ビルドでも同じ一覧から、直接開けるディレクトリを用意する。
export const challengePaths = [
  catalog,
  festival,
  ...BUILTIN_CHALLENGES.flatMap(({ slug, followUp }) =>
    followUp ? [builtinPath(slug), builtinPath(slug, true)] : [builtinPath(slug)],
  ),
  guide,
  delivery,
  audit,
  boss,
  bossDesign,
  custom,
  reservation,
  privateDatabase,
];

export function pathOf(view: Screen): string {
  switch (view.screen) {
    case "festival":
      return festival;
    case "ordersLesson":
      return view.followUp ? audit : delivery;
    case "ordersGuide":
      return guide;
    case "catalog":
      return catalog;
    case "picker":
      return "";
    case "worldBoss":
      return view.advanced ? bossDesign : boss;
    case "reservation":
      return reservation;
    case "privateDatabase":
      return privateDatabase;
    case "design":
      return view.challenge.slug ? builtinPath(view.challenge.slug, view.followUp) : custom;
  }
}

export function screenAt(pathname: string, base: string, state: unknown): Screen {
  const picker = { screen: "picker" } as const;
  if (!pathname.startsWith(base)) return picker;
  const path = pathname.slice(base.length).replace(/\/?$/, "/");
  if (path === festival) return { screen: "festival" };
  if (path === catalog) return { screen: "catalog" };
  if (path === delivery || path === audit)
    return { screen: "ordersLesson", followUp: path === audit };
  if (path === guide) return { screen: "ordersGuide" };
  if (path === boss || path === bossDesign)
    return { screen: "worldBoss", advanced: path === bossDesign };
  if (path === reservation) return { screen: "reservation" };
  if (path === privateDatabase) return { screen: "privateDatabase" };
  const extended = BUILTIN_CHALLENGES.find((c) => c.followUp && builtinPath(c.slug, true) === path);
  if (extended) return { screen: "design", challenge: extended, followUp: true };
  const challenge =
    path === custom && typeof state === "string"
      ? challengeFromPastedText(state)
      : BUILTIN_CHALLENGES.find((c) => builtinPath(c.slug) === path);
  return challenge ? { screen: "design", challenge, followUp: false } : picker;
}
