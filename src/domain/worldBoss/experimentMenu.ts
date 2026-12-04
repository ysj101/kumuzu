import { attackIdOf } from "./attackNaming.ts";
import { ATTACK_DAMAGE } from "./challenge.ts";
import type { ResolvedExecution } from "./configurationResolution.ts";
import type { ReferenceConfiguration } from "./experimentExpectation.ts";
import type { ExperimentProcedure } from "./experimentProcedure.ts";

const FIRST_ATTACK_ORDINAL = 1;

export const AOI_FIRST_ATTACK_ID = attackIdOf("aoi", FIRST_ATTACK_ORDINAL);
export const REN_FIRST_ATTACK_ID = attackIdOf("ren", FIRST_ATTACK_ORDINAL);

// その実験で観察したい場面が現れる構成。requirement は、どんな構成かの説明。
// 図の構成が suits に合わなければ、reference の参照構成を図に読み込んでから始める
export type ExperimentSetting = {
  reference: ReferenceConfiguration;
  requirement: string;
  suits: (execution: ResolvedExecution) => boolean;
};

// 実験メニューの 1 項目。question は、実験の前に予想してもらう問い。
// setting が null の実験は、図の構成のまま始める
export type MenuExperiment = {
  id: string;
  title: string;
  question: string;
  procedure: ExperimentProcedure;
  setting: ExperimentSetting | null;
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
  setting: null,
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
  setting: null,
};

export const E3_WORKER_STOP_EXPERIMENT: MenuExperiment = {
  id: "E3",
  title: "集計停止",
  question:
    "集計ワーカーを止めているあいだにアオイが攻撃すると、アオイの端末には何が表示され、DB の確定HP はいくつになるか。再開すると、どう変わるか。",
  procedure: {
    initialHp: 3,
    steps: [
      { action: "stopWorker" },
      { action: "press", attackId: AOI_FIRST_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "observe" },
      { action: "resumeWorker" },
      { action: "awaitObservation", attackId: AOI_FIRST_ATTACK_ID, point: "confirmed" },
      { action: "observe" },
    ],
  },
  setting: {
    reference: "referenceAsync",
    requirement: "キューと集計ワーカーを通す非同期の構成",
    suits: ({ mode }) => mode === "async",
  },
};

export const E4_DELAYED_DISPLAY_EXPERIMENT: MenuExperiment = {
  id: "E4",
  title: "片側の表示遅延",
  question:
    "残りHP 1 のボスをレンが討伐する。実験装置がアオイへの通知だけを保留すると、DB、レンの端末、アオイの端末は、それぞれ何を示すか。",
  procedure: {
    initialHp: 1,
    steps: [
      { action: "holdNotifications", playerId: "aoi" },
      { action: "press", attackId: REN_FIRST_ATTACK_ID, playerId: "ren", damage: ATTACK_DAMAGE },
      { action: "awaitObservation", attackId: REN_FIRST_ATTACK_ID, point: "confirmed" },
      { action: "observe" },
      { action: "releaseNotifications", playerId: "aoi" },
      { action: "observe" },
    ],
  },
  setting: {
    reference: "referenceNotified",
    requirement: "通知で端末の表示を作る構成",
    suits: ({ display }) => display.method === "notification",
  },
};

// 最初に通す一局を先頭に置く
export const EXPERIMENT_MENU: MenuExperiment[] = [
  E2_LAST_HIT_EXPERIMENT,
  E1_NORMAL_EXPERIMENT,
  E3_WORKER_STOP_EXPERIMENT,
  E4_DELAYED_DISPLAY_EXPERIMENT,
];

// その実験を始める前に、図へ読み込む参照構成。図の構成のまま始めるときは null。
// execution は、図から解決できた実行の形。解決できていなければ null
export const referenceToLoadFor = (
  { setting }: MenuExperiment,
  execution: ResolvedExecution | null,
): ReferenceConfiguration | null =>
  setting === null || (execution !== null && setting.suits(execution)) ? null : setting.reference;
