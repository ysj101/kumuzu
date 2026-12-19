import { CHALLENGE_PORTS } from "../../domain/privateDatabase/challenge.ts";
import {
  isEc2Instance,
  type PrivateDatabaseConfiguration,
} from "../../domain/privateDatabase/configuration.ts";
import type { ReachabilityQuery } from "../../domain/privateDatabase/reachability.ts";
import { INTERNET_MARK_ID, PALETTE_KIND_LABEL } from "./placement.ts";
import { COMMON_PORTS, type CommonPort } from "./port.ts";

// 画面で選んだ組。送り元は構成図と同じ節の ID で持ち、矢印を引くときと同じ語彙で選べるようにする
export type ReachabilityChoice = { fromNodeId: string; to: string; port: number };

export type SideChoice = { nodeId: string; label: string };

export const destinationChoicesOf = (configuration: PrivateDatabaseConfiguration): SideChoice[] =>
  configuration.elements.filter(isEc2Instance).map(({ id, label }) => ({ nodeId: id, label }));

// インターネットは矢印を引いていなくても選べる。届かないことを確かめるのもお題のうち
export const sourceChoicesOf = (configuration: PrivateDatabaseConfiguration): SideChoice[] => [
  { nodeId: INTERNET_MARK_ID, label: PALETTE_KIND_LABEL.internet },
  ...destinationChoicesOf(configuration),
];

// よく使うポートに、図の矢印で選んだポートを足す
export const portChoicesOf = (configuration: PrivateDatabaseConfiguration): CommonPort[] => [
  ...COMMON_PORTS,
  ...[...new Set(configuration.connections.map(({ port }) => port))]
    .filter((port) => !COMMON_PORTS.some((common) => common.port === port))
    .toSorted((one, other) => one - other)
    .map((port) => ({ port, label: `TCP ${port}` })),
];

export const INITIAL_CHOICE: ReachabilityChoice = {
  fromNodeId: INTERNET_MARK_ID,
  to: "",
  port: CHALLENGE_PORTS.web,
};

// 選んだ EC2 や矢印が構成から消えても選び直さずに済むよう、今ある候補に落とす。
// 送り先になる EC2 が無ければ、確かめられる組が無いので null
export const resolvedChoiceOf = (
  configuration: PrivateDatabaseConfiguration,
  chosen: ReachabilityChoice,
): ReachabilityChoice | null => {
  const [firstDestination] = destinationChoicesOf(configuration);
  if (firstDestination === undefined) return null;
  const onSide = (choices: SideChoice[], nodeId: string) =>
    choices.some((choice) => choice.nodeId === nodeId);
  return {
    fromNodeId: onSide(sourceChoicesOf(configuration), chosen.fromNodeId)
      ? chosen.fromNodeId
      : INTERNET_MARK_ID,
    to: onSide(destinationChoicesOf(configuration), chosen.to)
      ? chosen.to
      : firstDestination.nodeId,
    port: portChoicesOf(configuration).some(({ port }) => port === chosen.port)
      ? chosen.port
      : INITIAL_CHOICE.port,
  };
};

export const reachabilityQueryOf = ({
  fromNodeId,
  to,
  port,
}: ReachabilityChoice): ReachabilityQuery => ({
  from:
    fromNodeId === INTERNET_MARK_ID
      ? { kind: "internet" }
      : { kind: "ec2Instance", id: fromNodeId },
  to,
  port,
});
