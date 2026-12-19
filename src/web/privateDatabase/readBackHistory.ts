import {
  isEc2Instance,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type {
  PrivateDatabaseReachability,
  ReachabilityVerdict,
} from "../../domain/privateDatabase/reachability.ts";
import type {
  PrivateDatabaseReadBack,
  ServerReadBack,
} from "../../domain/privateDatabase/readBack.ts";
import { applyProgressOf, resourceKeyOf } from "./applyStatus.ts";

// configuration は調べたときに送った構成そのもの。あとで図を変えても、結果はこの構成に付いたまま残る。
// verdicts は届くかを確かめたときだけ付く。所属と経路を調べただけなら空
export type ReadBackRecord = {
  order: number;
  version: number;
  configuration: PrivateDatabaseConfiguration;
  result: PrivateDatabaseReadBack;
  verdicts: ReachabilityVerdict[];
};

export type ServerFact = { elementId: string; label: string; readBack: ServerReadBack };

const NOT_IN_RESULT: ServerReadBack = {
  status: "unread",
  reason: "読み戻しの結果に、このサーバーがありません",
};

// 反映が見る項目（種類・ID・所属・アドレス範囲・インターネットへの切り替え）が同じ構成には、同じ版を付ける。
// 名前や座標を変えただけでは版を変えない
export const configurationVersionOf = (
  records: ReadBackRecord[],
  configuration: PrivateDatabaseConfiguration,
): number => {
  const resourceKey = resourceKeyOf(configuration);
  const same = records.find((record) => resourceKeyOf(record.configuration) === resourceKey);
  return same?.version ?? Math.max(0, ...records.map(({ version }) => version)) + 1;
};

const appended = (
  records: ReadBackRecord[],
  configuration: PrivateDatabaseConfiguration,
  result: PrivateDatabaseReadBack,
  verdicts: ReachabilityVerdict[],
): ReadBackRecord[] => [
  ...records,
  {
    order: records.length + 1,
    version: configurationVersionOf(records, configuration),
    configuration,
    result,
    verdicts,
  },
];

export const withReadBack = (
  records: ReadBackRecord[],
  configuration: PrivateDatabaseConfiguration,
  result: PrivateDatabaseReadBack,
): ReadBackRecord[] => appended(records, configuration, result, []);

// 届くかの口は読み戻しも返すので、同じ並びに積む。構成の版と「何回目」を一つの数え方で済ませる
export const withReachability = (
  records: ReadBackRecord[],
  configuration: PrivateDatabaseConfiguration,
  { readBack, verdicts }: PrivateDatabaseReachability,
): ReadBackRecord[] => appended(records, configuration, readBack, verdicts);

// 要素 ID が constructor などでも、継承した値を結果と取り違えない
const serverIn = (servers: Record<string, ServerReadBack>, elementId: string): ServerReadBack =>
  Object.hasOwn(servers, elementId) ? (servers[elementId] ?? NOT_IN_RESULT) : NOT_IN_RESULT;

// 調べたときの構成の並びと名前で、EC2 ごとの事実を並べる
export const serverFactsOf = ({ configuration, result }: ReadBackRecord): ServerFact[] =>
  configuration.elements.filter(isEc2Instance).map((server) => ({
    elementId: server.id,
    label: server.label,
    readBack: serverIn(result.servers, server.id),
  }));

export const labelIn = (configuration: PrivateDatabaseConfiguration, elementId: string): string =>
  configuration.elements.find((element) => element.id === elementId)?.label ?? elementId;

// 読み戻す前の反映が終わらなかった理由。終わっていれば null
export const applyFailureOf = ({ configuration, result }: ReadBackRecord): string | null => {
  const progress = applyProgressOf(
    { configuration, outcome: { applied: true, result: result.applied } },
    configuration,
  );
  return progress.state === "stopped" || progress.state === "unread" ? progress.reason : null;
};
