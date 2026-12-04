import type { AttackId, RunId } from "../src/domain/worldBoss/attack.ts";
import type { AttackResult, ConfirmedSnapshot } from "../src/domain/worldBoss/bossState.ts";
import { ATTACK_DAMAGE } from "../src/domain/worldBoss/challenge.ts";
import type {
  ExpectedOutcome,
  ExperimentScenario,
} from "../src/domain/worldBoss/experimentExpectation.ts";
import { observationLogSchema } from "../src/domain/worldBoss/observationEvent.ts";
import type {
  ObservationLog,
  UnnumberedObservation,
} from "../src/domain/worldBoss/observationEvent.ts";
import type { PlayerId } from "../src/domain/worldBoss/player.ts";
import type { TerminalDisplay } from "../src/domain/worldBoss/terminalDisplay.ts";

export type UnnumberedEvent = UnnumberedObservation;

const FIRST_SEQUENCE = 1;

export const observationLogOf = (runId: RunId, events: UnnumberedEvent[]): ObservationLog =>
  observationLogSchema.parse(
    events.map((event, index) => ({ ...event, runId, sequence: FIRST_SEQUENCE + index })),
  );

export const pressed = (attackId: AttackId, playerId: PlayerId): UnnumberedEvent => ({
  point: "pressed",
  source: "terminal",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: { damage: ATTACK_DAMAGE } },
});

export const held = (attackId: AttackId, playerId: PlayerId): UnnumberedEvent => ({
  point: "held",
  source: "experimentRig",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: { holdPoint: "beforeAcceptance" } },
});

export const released = (attackId: AttackId, playerId: PlayerId): UnnumberedEvent => ({
  point: "released",
  source: "experimentRig",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: { holdPoint: "beforeAcceptance" } },
});

export const accepted = (attackId: AttackId, playerId: PlayerId): UnnumberedEvent => ({
  point: "accepted",
  source: "reception",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: null },
});

export const failedAcceptance = (attackId: AttackId, playerId: PlayerId): UnnumberedEvent => ({
  point: "accepted",
  source: "reception",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "failed", reason: "接続できません" },
});

// SQS が返す MessageId は送信のたびに変わるので、記録どうしを比べるときは messageId を除く
export const enqueued = (
  attackId: AttackId,
  playerId: PlayerId,
  messageId: string,
): UnnumberedEvent => ({
  point: "enqueued",
  source: "sqs",
  attackId,
  terminalPlayerId: playerId,
  outcome: { status: "observed", response: { messageId } },
});

export const workerSwitched = (point: "workerStopped" | "workerResumed"): UnnumberedEvent => ({
  point,
  source: "experimentRig",
  attackId: null,
  terminalPlayerId: null,
  outcome: { status: "observed", response: null },
});

export const confirmed = (result: AttackResult): UnnumberedEvent => ({
  point: "confirmed",
  source: "database",
  attackId: result.attackId,
  terminalPlayerId: result.playerId,
  outcome: { status: "observed", response: result },
});

export const terminalReflected = (
  display: TerminalDisplay,
  attackId: AttackId | null,
): UnnumberedEvent => ({
  point: "terminalReflected",
  source: "terminal",
  attackId,
  terminalPlayerId: display.playerId,
  outcome: { status: "observed", response: display },
});

export const confirmedStateRead = (snapshot: ConfirmedSnapshot): UnnumberedEvent => ({
  point: "confirmedStateRead",
  source: "database",
  attackId: null,
  terminalPlayerId: null,
  outcome: { status: "observed", response: snapshot },
});

export const AOI_ATTACK_ID = "attack-aoi-1";
export const REN_ATTACK_ID = "attack-ren-1";

const E1_AOI_HIT: AttackResult = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp: 2,
  stateVersion: 1,
  decisive: false,
};

const E1_CONFIRMED: ConfirmedSnapshot = {
  boss: { confirmedHp: 2, stateVersion: 1, lastHit: null },
  attackResults: [E1_AOI_HIT],
};

const E1_AOI_DISPLAY: TerminalDisplay = {
  playerId: "aoi",
  displayedHp: 2,
  lastReceivedVersion: 1,
  attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
};

const E1_REN_DISPLAY: TerminalDisplay = {
  playerId: "ren",
  displayedHp: 2,
  lastReceivedVersion: 1,
  attacks: [],
};

const E1_OUTCOME: ExpectedOutcome = {
  confirmed: E1_CONFIRMED,
  terminalDisplays: [E1_AOI_DISPLAY, E1_REN_DISPLAY],
  attackOrders: {
    pressed: [AOI_ATTACK_ID],
    accepted: [AOI_ATTACK_ID],
    confirmed: [AOI_ATTACK_ID],
  },
};

export const E1_NORMAL: ExperimentScenario = {
  id: "E1",
  title: "正常系",
  procedure: {
    initialHp: 3,
    steps: [
      { action: "press", attackId: AOI_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" },
      { action: "refreshTerminals" },
      { action: "observe" },
    ],
  },
  expectations: [
    { kind: "fixedOutcome", configuration: "referenceSync", outcome: E1_OUTCOME },
    { kind: "fixedOutcome", configuration: "referenceAsync", outcome: E1_OUTCOME },
  ],
};

export const E1_REFERENCE_SYNC_LOG: ObservationLog = observationLogOf("run-e1", [
  pressed(AOI_ATTACK_ID, "aoi"),
  accepted(AOI_ATTACK_ID, "aoi"),
  confirmed(E1_AOI_HIT),
  terminalReflected(E1_AOI_DISPLAY, AOI_ATTACK_ID),
  terminalReflected(E1_AOI_DISPLAY, null),
  terminalReflected(E1_REN_DISPLAY, null),
  confirmedStateRead(E1_CONFIRMED),
]);

const E2_REN_DECISIVE_HIT: AttackResult = {
  attackId: REN_ATTACK_ID,
  playerId: "ren",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp: 0,
  stateVersion: 1,
  decisive: true,
};

const E2_AOI_REJECTED: AttackResult = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion: 1,
  decisiveAttackId: REN_ATTACK_ID,
};

const E2_CONFIRMED: ConfirmedSnapshot = {
  boss: {
    confirmedHp: 0,
    stateVersion: 1,
    lastHit: { winnerPlayerId: "ren", decisiveAttackId: REN_ATTACK_ID },
  },
  attackResults: [E2_REN_DECISIVE_HIT, E2_AOI_REJECTED],
};

const E2_AOI_DISPLAY: TerminalDisplay = {
  playerId: "aoi",
  displayedHp: 0,
  lastReceivedVersion: 1,
  attacks: [{ attackId: AOI_ATTACK_ID, status: "rejectedAfterDefeat" }],
};

const E2_REN_DISPLAY: TerminalDisplay = {
  playerId: "ren",
  displayedHp: 0,
  lastReceivedVersion: 1,
  attacks: [{ attackId: REN_ATTACK_ID, status: "hitConfirmed" }],
};

export const E2_LAST_HIT: ExperimentScenario = {
  id: "E2",
  title: "最後の一撃",
  procedure: {
    initialHp: 1,
    steps: [
      { action: "hold", attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" },
      { action: "press", attackId: AOI_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "press", attackId: REN_ATTACK_ID, playerId: "ren", damage: ATTACK_DAMAGE },
      { action: "awaitObservation", attackId: REN_ATTACK_ID, point: "confirmed" },
      { action: "release", attackId: AOI_ATTACK_ID },
      { action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" },
      { action: "observe" },
    ],
  },
  expectations: [
    {
      kind: "fixedOutcome",
      configuration: "referenceSync",
      outcome: {
        confirmed: E2_CONFIRMED,
        terminalDisplays: [E2_AOI_DISPLAY, E2_REN_DISPLAY],
        attackOrders: {
          pressed: [AOI_ATTACK_ID, REN_ATTACK_ID],
          accepted: [REN_ATTACK_ID, AOI_ATTACK_ID],
          confirmed: [REN_ATTACK_ID, AOI_ATTACK_ID],
        },
      },
    },
  ],
};

export const E2_REFERENCE_SYNC_LOG: ObservationLog = observationLogOf("run-e2", [
  pressed(AOI_ATTACK_ID, "aoi"),
  held(AOI_ATTACK_ID, "aoi"),
  pressed(REN_ATTACK_ID, "ren"),
  accepted(REN_ATTACK_ID, "ren"),
  confirmed(E2_REN_DECISIVE_HIT),
  terminalReflected(E2_REN_DISPLAY, REN_ATTACK_ID),
  released(AOI_ATTACK_ID, "aoi"),
  accepted(AOI_ATTACK_ID, "aoi"),
  confirmed(E2_AOI_REJECTED),
  terminalReflected(E2_AOI_DISPLAY, AOI_ATTACK_ID),
  confirmedStateRead(E2_CONFIRMED),
]);

const E5_AOI_DECISIVE_HIT: AttackResult = {
  attackId: AOI_ATTACK_ID,
  playerId: "aoi",
  damage: ATTACK_DAMAGE,
  outcome: "hitConfirmed",
  confirmedHp: 0,
  stateVersion: 1,
  decisive: true,
};

const E5_REN_REJECTED: AttackResult = {
  attackId: REN_ATTACK_ID,
  playerId: "ren",
  damage: ATTACK_DAMAGE,
  outcome: "rejectedAfterDefeat",
  confirmedHp: 0,
  stateVersion: 1,
  decisiveAttackId: AOI_ATTACK_ID,
};

const E5_PRESSED_ORDER = [AOI_ATTACK_ID, REN_ATTACK_ID];

// 受付に届く順は同時解放では決まらないので、どちらの結果でも固定しない
const E5_AOI_WINS: ExpectedOutcome = {
  confirmed: {
    boss: {
      confirmedHp: 0,
      stateVersion: 1,
      lastHit: { winnerPlayerId: "aoi", decisiveAttackId: AOI_ATTACK_ID },
    },
    attackResults: [E5_AOI_DECISIVE_HIT, E5_REN_REJECTED],
  },
  terminalDisplays: [
    {
      playerId: "aoi",
      displayedHp: 0,
      lastReceivedVersion: 1,
      attacks: [{ attackId: AOI_ATTACK_ID, status: "hitConfirmed" }],
    },
    {
      playerId: "ren",
      displayedHp: 0,
      lastReceivedVersion: 1,
      attacks: [{ attackId: REN_ATTACK_ID, status: "rejectedAfterDefeat" }],
    },
  ],
  attackOrders: { pressed: E5_PRESSED_ORDER, confirmed: [AOI_ATTACK_ID, REN_ATTACK_ID] },
};

const E5_REN_WINS: ExpectedOutcome = {
  confirmed: E2_CONFIRMED,
  terminalDisplays: [E2_AOI_DISPLAY, E2_REN_DISPLAY],
  attackOrders: { pressed: E5_PRESSED_ORDER, confirmed: [REN_ATTACK_ID, AOI_ATTACK_ID] },
};

export const E5_SIMULTANEOUS_AND_RESEND: ExperimentScenario = {
  id: "E5",
  title: "同時確定・再送",
  procedure: {
    initialHp: 1,
    steps: [
      { action: "hold", attackId: AOI_ATTACK_ID, holdPoint: "beforeAcceptance" },
      { action: "hold", attackId: REN_ATTACK_ID, holdPoint: "beforeAcceptance" },
      { action: "press", attackId: AOI_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "press", attackId: REN_ATTACK_ID, playerId: "ren", damage: ATTACK_DAMAGE },
      { action: "releaseTogether", attackIds: [AOI_ATTACK_ID, REN_ATTACK_ID] },
      { action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" },
      { action: "awaitObservation", attackId: REN_ATTACK_ID, point: "confirmed" },
      { action: "resendDecisive" },
      { action: "observe" },
    ],
  },
  expectations: [
    {
      kind: "oneOfOutcomes",
      configuration: "referenceSync",
      outcomes: [E5_AOI_WINS, E5_REN_WINS],
    },
  ],
};

export const E3_CONFIRMED_WHILE_STOPPED: ConfirmedSnapshot = {
  boss: { confirmedHp: 3, stateVersion: 0, lastHit: null },
  attackResults: [],
};

// 集計ワーカーが止まっているあいだ、端末が知っているのは受付の応答だけ
export const E3_AOI_DISPLAY_WHILE_STOPPED: TerminalDisplay = {
  playerId: "aoi",
  displayedHp: 3,
  lastReceivedVersion: 0,
  attacks: [{ attackId: AOI_ATTACK_ID, status: "accepted" }],
};

// 端末表示を更新する手順が無いので、最後の端末表示は固定しない
const E3_OUTCOME: ExpectedOutcome = {
  confirmed: E1_CONFIRMED,
  terminalDisplays: [],
  attackOrders: {
    pressed: [AOI_ATTACK_ID],
    accepted: [AOI_ATTACK_ID],
    confirmed: [AOI_ATTACK_ID],
  },
};

export const E3_WORKER_STOPPED: ExperimentScenario = {
  id: "E3",
  title: "集計停止",
  procedure: {
    initialHp: 3,
    steps: [
      { action: "stopWorker" },
      { action: "press", attackId: AOI_ATTACK_ID, playerId: "aoi", damage: ATTACK_DAMAGE },
      { action: "observe" },
      { action: "resumeWorker" },
      { action: "awaitObservation", attackId: AOI_ATTACK_ID, point: "confirmed" },
      { action: "observe" },
    ],
  },
  expectations: [
    { kind: "fixedOutcome", configuration: "referenceAsync", outcome: E3_OUTCOME },
    { kind: "fixedOutcome", configuration: "referenceSync", outcome: E3_OUTCOME },
  ],
};

// 手順ごとの結果。同期構成では、集計ワーカーの停止と再開が適用不能になり、押下の応答が確定になる
export const E3_REFERENCE_ASYNC_STEP_STATUSES = [
  "workerStopped",
  "accepted",
  "confirmedStateRead",
  "workerResumed",
  "observationRecorded",
  "confirmedStateRead",
];
export const E3_REFERENCE_SYNC_STEP_STATUSES = [
  "notApplicable",
  "confirmed",
  "confirmedStateRead",
  "notApplicable",
  "observationRecorded",
  "confirmedStateRead",
];

export const E3_REFERENCE_ASYNC_LOG: ObservationLog = observationLogOf("run-e3", [
  workerSwitched("workerStopped"),
  pressed(AOI_ATTACK_ID, "aoi"),
  accepted(AOI_ATTACK_ID, "aoi"),
  enqueued(AOI_ATTACK_ID, "aoi", "message-aoi-1"),
  terminalReflected(E3_AOI_DISPLAY_WHILE_STOPPED, AOI_ATTACK_ID),
  confirmedStateRead(E3_CONFIRMED_WHILE_STOPPED),
  workerSwitched("workerResumed"),
  confirmed(E1_AOI_HIT),
  confirmedStateRead(E1_CONFIRMED),
]);

export const E3_REFERENCE_SYNC_LOG: ObservationLog = observationLogOf("run-e3-sync", [
  pressed(AOI_ATTACK_ID, "aoi"),
  accepted(AOI_ATTACK_ID, "aoi"),
  confirmed(E1_AOI_HIT),
  confirmedStateRead(E1_CONFIRMED),
  confirmedStateRead(E1_CONFIRMED),
]);
