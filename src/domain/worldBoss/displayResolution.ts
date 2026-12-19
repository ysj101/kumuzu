import { COMPONENT_KIND_LABEL, TERMINAL_KIND_OF_PLAYER } from "./component.ts";
import {
  linesFrom,
  localNodeOf,
  nameOf,
  nodeOf,
  operationNameOf,
  problemAt,
  type Snapshot,
  type SnapshotConnection,
  type SnapshotNode,
} from "./configurationLines.ts";
import type { ConfigurationProblem } from "./configurationResolution.ts";
import { playerIdSchema, type PlayerId } from "./player.ts";

// 端末の表示の作り方。declared が false の読直しは、表示の線を 1 本も描いていない図の既定
export type TerminalDisplaySetup =
  | { method: "reread"; declared: boolean }
  | {
      method: "notification";
      notifierNodeId: string;
      publisherNodeId: string;
      subscribers: PlayerId[];
    };
export type DisplayMethod = TerminalDisplaySetup["method"];

export const DISPLAY_METHOD_LABEL: Record<DisplayMethod, string> = {
  reread: "読直し",
  notification: "通知",
};

export const DISPLAY_METHOD_SUMMARY: Record<DisplayMethod, string> = {
  reread: "端末の表示は読直しで作ります（各端末が「表示を更新」で確定状態を読み直します）",
  notification:
    "端末の表示は通知で作ります（確定のたびにAppSync Eventsが各端末へ届け、端末は届いた最新バージョンを表示します）",
};

export const UNDECLARED_REREAD_NOTE =
  "図に表示の線（読直し・通知）が無いので、既定の読直しで実行します";

// HP を確定する部品（同期では受付、非同期では集計ワーカー）と、確定状態を持つテーブル
export type ConfirmingRoute = { updaterNodeId: string; tableNodeId: string };

// setup が null なのは、問題があるか、攻撃の経路が解決できず通知を出す部品が決まらないとき
export type DisplayResolution = {
  setup: TerminalDisplaySetup | null;
  problems: ConfigurationProblem[];
};

type TerminalLines = {
  playerId: PlayerId;
  terminal: SnapshotNode;
  reads: SnapshotConnection[];
  notified: boolean;
};
type DisplayLines = {
  notifier: SnapshotNode;
  terminals: TerminalLines[];
  handOvers: SnapshotConnection[];
};

const READ = operationNameOf("readConfirmedState");
const NOTIFY = operationNameOf("notifyConfirmedState");
const HAND_OVER = operationNameOf("handOverConfirmedState");
const TABLE_KIND_NAME = `「${COMPONENT_KIND_LABEL.dynamoDbTable}」`;

const displayLinesOf = (snapshot: Snapshot): DisplayLines => {
  const notifier = localNodeOf(snapshot, "notifier");
  const notifiedNodeIds = linesFrom(snapshot, notifier.id, "notifyConfirmedState").map(
    (line) => line.targetNodeId,
  );
  const terminals = playerIdSchema.options.map((playerId) => {
    const terminal = localNodeOf(snapshot, TERMINAL_KIND_OF_PLAYER[playerId]);
    return {
      playerId,
      terminal,
      reads: linesFrom(snapshot, terminal.id, "readConfirmedState"),
      notified: notifiedNodeIds.includes(terminal.id),
    };
  });
  const handOvers = snapshot.connections.filter(
    ({ operation }) => operation === "handOverConfirmedState",
  );
  return { notifier, terminals, handOvers };
};

// 読直しの線と通知の線の両方がある図。同じ端末に両方あれば、その端末を示す
const mixedProblemsOf = ({ notifier, terminals }: DisplayLines): ConfigurationProblem[] => {
  const doubled = terminals.filter(({ reads, notified }) => reads.length > 0 && notified);
  if (doubled.length > 0) {
    return doubled.map(({ terminal }) =>
      problemAt(
        "ambiguousConnection",
        terminal.id,
        `${nameOf(terminal)}に、${READ}と${NOTIFY}の両方の線があります。どちらで表示を作るかが決まらないので、どちらかを外します`,
      ),
    );
  }
  const message = `読直しの線（${READ}）と通知の線（${HAND_OVER}、${NOTIFY}）が混ざっています。端末ごとに表示の作り方が違うと、表示の食い違いが通知の遅れによるのか方式の違いによるのかを見分けられないので、二人の端末は同じ方式にします。どちらかの線を外します`;
  return [problemAt("ambiguousConnection", notifier.id, message)];
};

const misreadTableProblemsOf = (
  snapshot: Snapshot,
  terminal: SnapshotNode,
  line: SnapshotConnection,
  route: ConfirmingRoute | null,
): ConfigurationProblem[] => {
  if (route === null || line.targetNodeId === route.tableNodeId) {
    return [];
  }
  const readTable = nameOf(nodeOf(snapshot, line.targetNodeId));
  const confirmedTable = nameOf(nodeOf(snapshot, route.tableNodeId));
  const message = `${nameOf(terminal)}が読み直す${readTable}は、HP を確定するテーブル${confirmedTable}ではありません。確定状態を持つテーブルから読み直します`;
  return [problemAt("misplacedConnection", terminal.id, message)];
};

const rereadProblemsOf = (
  snapshot: Snapshot,
  { terminal, reads }: TerminalLines,
  route: ConfirmingRoute | null,
): ConfigurationProblem[] => {
  const [line, ...otherLines] = reads;
  if (line === undefined) {
    const message = `${nameOf(terminal)}から${TABLE_KIND_NAME}への${READ}がありません。読直しでは、二人の端末がそれぞれ確定状態を読み直します`;
    return [problemAt("missingConnection", terminal.id, message)];
  }
  if (otherLines.length > 0) {
    const message = `${nameOf(terminal)}から複数の${TABLE_KIND_NAME}へ${READ}が引かれています。読み直すテーブルは 1 個にします`;
    return [problemAt("ambiguousConnection", terminal.id, message)];
  }
  return misreadTableProblemsOf(snapshot, terminal, line, route);
};

const notifyLineProblemsOf = ({ notifier, terminals }: DisplayLines): ConfigurationProblem[] =>
  terminals
    .filter(({ notified }) => !notified)
    .map(({ terminal }) =>
      problemAt(
        "missingConnection",
        notifier.id,
        `${nameOf(notifier)}から${nameOf(terminal)}への${NOTIFY}がありません。通知では、二人の端末のどちらにも届けます`,
      ),
    );

const misplacedHandOverOf = (
  snapshot: Snapshot,
  notifier: SnapshotNode,
  updater: SnapshotNode | undefined,
  line: SnapshotConnection,
): ConfigurationProblem => {
  const source = nameOf(nodeOf(snapshot, line.sourceNodeId));
  const message = `${source}から${nameOf(notifier)}への${HAND_OVER}は実行できません。この構成で HP を確定するのは${nameOf(updater)}で、${source}は確定を知りません。線を外します`;
  return problemAt("misplacedConnection", line.sourceNodeId, message);
};

// 通知配送へ更新を渡せるのは、HP を確定した部品だけ
const handOverProblemsOf = (
  snapshot: Snapshot,
  { notifier, handOvers }: DisplayLines,
  route: ConfirmingRoute | null,
): ConfigurationProblem[] => {
  if (route === null) {
    const message = `HP を確定する部品（受付または集計ワーカー）から${nameOf(notifier)}への${HAND_OVER}がありません`;
    return handOvers.length > 0 ? [] : [problemAt("missingConnection", notifier.id, message)];
  }
  const updater = nodeOf(snapshot, route.updaterNodeId);
  const fromUpdater = handOvers.some((line) => line.sourceNodeId === route.updaterNodeId);
  const missing = `${nameOf(updater)}から${nameOf(notifier)}への${HAND_OVER}がありません。この構成で HP を確定するのは${nameOf(updater)}なので、ここから${nameOf(notifier)}へ渡します`;
  return [
    ...(fromUpdater ? [] : [problemAt("missingConnection", route.updaterNodeId, missing)]),
    ...handOvers
      .filter((line) => line.sourceNodeId !== route.updaterNodeId)
      .map((line) => misplacedHandOverOf(snapshot, notifier, updater, line)),
  ];
};

const notificationOf = (
  snapshot: Snapshot,
  lines: DisplayLines,
  route: ConfirmingRoute | null,
): DisplayResolution => {
  const problems = [...handOverProblemsOf(snapshot, lines, route), ...notifyLineProblemsOf(lines)];
  if (problems.length > 0 || route === null) {
    return { setup: null, problems };
  }
  const { notifier } = lines;
  return {
    setup: {
      method: "notification",
      notifierNodeId: notifier.id,
      publisherNodeId: route.updaterNodeId,
      subscribers: lines.terminals
        .filter(({ notified }) => notified)
        .map(({ playerId }) => playerId),
    },
    problems,
  };
};

const rereadOf = (
  snapshot: Snapshot,
  { terminals }: DisplayLines,
  route: ConfirmingRoute | null,
): DisplayResolution => {
  const problems = terminals.flatMap((lines) => rereadProblemsOf(snapshot, lines, route));
  return { setup: problems.length === 0 ? { method: "reread", declared: true } : null, problems };
};

// 端末の表示の作り方を、図の読直しの線と通知の線から決める。route は、攻撃の経路が解決できていなければ null
export const resolveDisplay = (
  snapshot: Snapshot,
  route: ConfirmingRoute | null,
): DisplayResolution => {
  const lines = displayLinesOf(snapshot);
  const wantsReread = lines.terminals.some(({ reads }) => reads.length > 0);
  const wantsNotification =
    lines.handOvers.length > 0 || lines.terminals.some(({ notified }) => notified);
  if (wantsReread && wantsNotification) {
    return { setup: null, problems: mixedProblemsOf(lines) };
  }
  if (wantsNotification) {
    return notificationOf(snapshot, lines, route);
  }
  return wantsReread
    ? rereadOf(snapshot, lines, route)
    : { setup: { method: "reread", declared: false }, problems: [] };
};
