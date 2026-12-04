import { attackIdOf } from "./attackNaming.ts";
import { ATTACK_DAMAGE } from "./challenge.ts";
import type { ExperimentProcedure } from "./experimentProcedure.ts";

const FIRST_ATTACK_ORDINAL = 1;

export const AOI_FIRST_ATTACK_ID = attackIdOf("aoi", FIRST_ATTACK_ORDINAL);
export const REN_FIRST_ATTACK_ID = attackIdOf("ren", FIRST_ATTACK_ORDINAL);

// 実験メニューの 1 項目。question は、実験の前に予想してもらう問い
export type MenuExperiment = {
  id: string;
  title: string;
  question: string;
  procedure: ExperimentProcedure;
};

export const E1_NORMAL_EXPERIMENT: MenuExperiment = {
  id: "E1",
  title: "正常系",
  question:
    "アオイが 1 回攻撃したあと、DB の確定HP と、アオイとレンの端末の表示HP はそれぞれいくつになるか。",
  procedure: {
    initialHp: 3,
    steps: [
      { action: "press", attackId: AOI_FIRST_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "awaitObservation", attackId: AOI_FIRST_ATTACK_ID, point: "confirmed" },
      { action: "refreshTerminals" },
      { action: "observe" },
    ],
  },
};

export const E2_LAST_HIT_EXPERIMENT: MenuExperiment = {
  id: "E2",
  title: "最後の一撃",
  question:
    "残りHP 1 のボスを、アオイ、レンの順に押す。実験装置がアオイの攻撃だけを受付の手前で止めると、「最後の一撃」は誰のものになるか。",
  procedure: {
    initialHp: 1,
    steps: [
      { action: "hold", attackId: AOI_FIRST_ATTACK_ID, holdPoint: "beforeAcceptance" },
      { action: "press", attackId: AOI_FIRST_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "press", attackId: REN_FIRST_ATTACK_ID, playerId: "ren", damage: ATTACK_DAMAGE },
      { action: "awaitObservation", attackId: REN_FIRST_ATTACK_ID, point: "confirmed" },
      { action: "release", attackId: AOI_FIRST_ATTACK_ID },
      { action: "awaitObservation", attackId: AOI_FIRST_ATTACK_ID, point: "confirmed" },
      { action: "observe" },
    ],
  },
};

// 最初に通す一局を先頭に置く
export const EXPERIMENT_MENU: MenuExperiment[] = [E2_LAST_HIT_EXPERIMENT, E1_NORMAL_EXPERIMENT];
