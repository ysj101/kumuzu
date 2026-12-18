import { z } from "zod";
import { elementIdSchema } from "../elementId.ts";
import {
  COMPONENT_KIND_LABEL,
  TERMINAL_KIND_OF_PLAYER,
  type AwsResourceKind,
} from "./component.ts";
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
import {
  resolveDisplay,
  type ConfirmingRoute,
  type TerminalDisplaySetup,
} from "./displayResolution.ts";
import { playerIdSchema } from "./player.ts";

// nodeId は、問題のある端点（線が出るはずの部品、または実行できない線の始点）。
// misplacedConnection は、引けるが、この構成では実行できない線
export const configurationProblemSchema = z.object({
  kind: z.enum(["missingConnection", "ambiguousConnection", "misplacedConnection"]),
  nodeId: elementIdSchema,
  message: z.string().min(1),
});
export type ConfigurationProblem = z.infer<typeof configurationProblemSchema>;

// 受付に届いた攻撃を、確定結果を待って応答する構成
type SyncRoute = { mode: "sync"; receptionNodeId: string; tableNodeId: string };
// 受付はキューへの登録で応答し、集計ワーカーがキューを読んで確定する構成
type AsyncRoute = {
  mode: "async";
  receptionNodeId: string;
  queueNodeId: string;
  workerNodeId: string;
  tableNodeId: string;
};
type ResolvedRoute = SyncRoute | AsyncRoute;
// display は、端末の表示の作り方（読直しか通知か）
export type ResolvedExecution = ResolvedRoute & { display: TerminalDisplaySetup };

export const EXECUTION_MODE_LABEL: Record<ResolvedExecution["mode"], string> = {
  sync: "同期",
  async: "非同期",
};

export const EXECUTION_MODE_SUMMARY: Record<ResolvedExecution["mode"], string> = {
  sync: "同期の構成として実行できます（受付が確定結果を待って応答します）",
  async: "非同期の構成として実行できます（受付はキューへの登録で応答し、集計ワーカーが確定します）",
};

export type ConfigurationResolution =
  | { status: "resolved"; execution: ResolvedExecution }
  | { status: "unresolved"; problems: ConfigurationProblem[] };

type RouteResolution = { route: ResolvedRoute } | { problems: ConfigurationProblem[] };

const TABLE_KIND_NAME = `「${COMPONENT_KIND_LABEL.dynamoDbTable}」`;
const QUEUE_KIND_NAME = `「${COMPONENT_KIND_LABEL.sqsQueue}」`;

const terminalProblemsOf = (snapshot: Snapshot, reception: SnapshotNode): ConfigurationProblem[] =>
  playerIdSchema.options.flatMap((playerId): ConfigurationProblem[] => {
    const terminal = localNodeOf(snapshot, TERMINAL_KIND_OF_PLAYER[playerId]);
    const message = `${nameOf(terminal)}から${nameOf(reception)}への${operationNameOf("sendAttack")}がありません`;
    return linesFrom(snapshot, terminal.id, "sendAttack").length > 0
      ? []
      : [problemAt("missingConnection", terminal.id, message)];
  });

const placementHintOf = (snapshot: Snapshot, kind: AwsResourceKind): string =>
  snapshot.nodes.some((node) => node.kind === kind)
    ? ""
    : `。パレットから「${COMPONENT_KIND_LABEL[kind]}」を置いてつなぎます`;

// HP を更新する部品（同期では受付、非同期では集計ワーカー）からテーブルへの線は、ちょうど 1 本
const tableLineProblemsOf = (snapshot: Snapshot, updater: SnapshotNode): ConfigurationProblem[] => {
  const updating = operationNameOf("updateHpConditionally");
  const lineCount = linesFrom(snapshot, updater.id, "updateHpConditionally").length;
  if (lineCount === 0) {
    const message = `${nameOf(updater)}から${TABLE_KIND_NAME}への${updating}がありません${placementHintOf(snapshot, "dynamoDbTable")}`;
    return [problemAt("missingConnection", updater.id, message)];
  }
  if (lineCount > 1) {
    const message = `${nameOf(updater)}から複数の${TABLE_KIND_NAME}へ${updating}が引かれています。確定状態を持つテーブルは 1 個にします`;
    return [problemAt("ambiguousConnection", updater.id, message)];
  }
  return [];
};

const resolveSyncRoute = (snapshot: Snapshot, reception: SnapshotNode): RouteResolution => {
  const problems = tableLineProblemsOf(snapshot, reception);
  const [line] = linesFrom(snapshot, reception.id, "updateHpConditionally");
  return problems.length > 0 || line === undefined
    ? { problems }
    : { route: { mode: "sync", receptionNodeId: reception.id, tableNodeId: line.targetNodeId } };
};

type AsyncLines = {
  store: SnapshotConnection[];
  receive: SnapshotConnection[];
  update: SnapshotConnection[];
};

const asyncLinesOf = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  worker: SnapshotNode,
): AsyncLines => ({
  store: linesFrom(snapshot, reception.id, "storeAcceptedAttack"),
  receive: snapshot.connections.filter(({ operation }) => operation === "receiveStoredAttack"),
  update: linesFrom(snapshot, worker.id, "updateHpConditionally"),
});

const storeLineProblemsOf = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  { store }: AsyncLines,
): ConfigurationProblem[] => {
  const storing = operationNameOf("storeAcceptedAttack");
  if (store.length === 0) {
    const message = `${nameOf(reception)}から${QUEUE_KIND_NAME}への${storing}がありません${placementHintOf(snapshot, "sqsQueue")}`;
    return [problemAt("missingConnection", reception.id, message)];
  }
  if (store.length > 1) {
    const message = `${nameOf(reception)}から複数の${QUEUE_KIND_NAME}へ${storing}が引かれています。受理した攻撃を格納するキューは 1 個にします`;
    return [problemAt("ambiguousConnection", reception.id, message)];
  }
  return [];
};

// 受付の格納先が 1 個に決まっているときだけ、そのキュー
const storeQueueOf = (snapshot: Snapshot, { store }: AsyncLines): SnapshotNode | undefined => {
  const [line, ...otherLines] = store;
  return line === undefined || otherLines.length > 0
    ? undefined
    : nodeOf(snapshot, line.targetNodeId);
};

const receiveLineProblemsOf = (
  snapshot: Snapshot,
  worker: SnapshotNode,
  lines: AsyncLines,
): ConfigurationProblem[] => {
  const receiving = operationNameOf("receiveStoredAttack");
  const storeQueue = storeQueueOf(snapshot, lines);
  const [line, ...otherLines] = lines.receive;
  if (line === undefined) {
    const message = `${storeQueue === undefined ? QUEUE_KIND_NAME : nameOf(storeQueue)}から${nameOf(worker)}への${receiving}がありません`;
    return [problemAt("missingConnection", storeQueue?.id ?? worker.id, message)];
  }
  if (otherLines.length > 0) {
    const message = `複数の${QUEUE_KIND_NAME}から${nameOf(worker)}へ${receiving}が引かれています。${nameOf(worker)}が読むキューは 1 個にします`;
    return [problemAt("ambiguousConnection", worker.id, message)];
  }
  if (storeQueue === undefined || storeQueue.id === line.sourceNodeId) {
    return [];
  }
  const readQueue = nameOf(nodeOf(snapshot, line.sourceNodeId));
  const message = `${nameOf(storeQueue)}から${nameOf(worker)}への${receiving}がありません（${nameOf(worker)}は${readQueue}から受信しています）。受付が格納するキューと、${nameOf(worker)}が読むキューを同じにします`;
  return [problemAt("missingConnection", storeQueue.id, message)];
};

const resolveAsyncRoute = (
  snapshot: Snapshot,
  reception: SnapshotNode,
  worker: SnapshotNode,
): RouteResolution => {
  const lines = asyncLinesOf(snapshot, reception, worker);
  const problems = [
    ...storeLineProblemsOf(snapshot, reception, lines),
    ...receiveLineProblemsOf(snapshot, worker, lines),
    ...tableLineProblemsOf(snapshot, worker),
  ];
  const [storeLine] = lines.store;
  const [updateLine] = lines.update;
  if (problems.length > 0 || storeLine === undefined || updateLine === undefined) {
    return { problems };
  }
  return {
    route: {
      mode: "async",
      receptionNodeId: reception.id,
      queueNodeId: storeLine.targetNodeId,
      workerNodeId: worker.id,
      tableNodeId: updateLine.targetNodeId,
    },
  };
};

const mixedRouteProblemOf = (reception: SnapshotNode): ConfigurationProblem =>
  problemAt(
    "ambiguousConnection",
    reception.id,
    `${nameOf(reception)}が直接${TABLE_KIND_NAME}を更新する同期の線と、キューと集計ワーカーを通す非同期の線の両方があります。攻撃に何をもって応答するかが決まらないので、どちらかの線を外します`,
  );

// 非同期の線が 1 本でもあれば、非同期の構成を作ろうとしていると読む
const resolveRoute = (snapshot: Snapshot, reception: SnapshotNode): RouteResolution => {
  const worker = localNodeOf(snapshot, "tallyWorker");
  const { store, receive, update } = asyncLinesOf(snapshot, reception, worker);
  const hasAsyncLine = store.length + receive.length + update.length > 0;
  const hasSyncLine = linesFrom(snapshot, reception.id, "updateHpConditionally").length > 0;
  if (hasAsyncLine && hasSyncLine) {
    return { problems: [mixedRouteProblemOf(reception)] };
  }
  return hasAsyncLine
    ? resolveAsyncRoute(snapshot, reception, worker)
    : resolveSyncRoute(snapshot, reception);
};

const confirmingRouteOf = (route: ResolvedRoute): ConfirmingRoute => ({
  updaterNodeId: route.mode === "sync" ? route.receptionNodeId : route.workerNodeId,
  tableNodeId: route.tableNodeId,
});

// 構成から実行先を解決する。実行できないときは、どの端点に問題があるかを返す
export const resolveConfiguration = (snapshot: Snapshot): ConfigurationResolution => {
  const reception = localNodeOf(snapshot, "reception");
  const resolved = resolveRoute(snapshot, reception);
  const route = "route" in resolved ? resolved.route : null;
  const display = resolveDisplay(snapshot, route === null ? null : confirmingRouteOf(route));
  const problems = [
    ...terminalProblemsOf(snapshot, reception),
    ...("problems" in resolved ? resolved.problems : []),
    ...display.problems,
  ];
  return route === null || display.setup === null || problems.length > 0
    ? { status: "unresolved", problems }
    : { status: "resolved", execution: { ...route, display: display.setup } };
};
