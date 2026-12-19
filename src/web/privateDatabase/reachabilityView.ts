import type { PrivateDatabaseConfiguration } from "../../domain/privateDatabase/configuration.ts";
import type {
  Reachability,
  ReachabilityStage,
  ReachabilityVerdict,
} from "../../domain/privateDatabase/reachability.ts";
import { PALETTE_KIND_LABEL } from "./placement.ts";
import { labelIn } from "./readBackHistory.ts";

const STAGE_LABEL: Record<ReachabilityStage["check"], string> = {
  internetRoute: "インターネットへの経路",
  publicIp: "パブリック IP",
  sameVpc: "同じ VPC",
  ingress: "許可",
};

const STATUS_LABEL: Record<Reachability["status"], string> = {
  reachable: "届く",
  unreachable: "届かない",
  unread: "読めなかった",
};

export type ShownStage = {
  check: ReachabilityStage["check"];
  label: string;
  met: boolean;
  detail: string;
};

export type ShownVerdict = {
  route: string;
  status: Reachability["status"];
  statusLabel: string;
  stages: ShownStage[];
  reason: string | null;
};

const shownStagesOf = (reachability: Reachability): ShownStage[] =>
  reachability.status === "unread"
    ? []
    : reachability.stages.map(({ check, met, detail }) => ({
        check,
        label: STAGE_LABEL[check],
        met,
        detail,
      }));

// 送り元と送り先は、確かめたときの構成の名前で示す。構成から消えた要素は要素 ID のまま出る
export const shownVerdictOf = (
  configuration: PrivateDatabaseConfiguration,
  { query, reachability }: ReachabilityVerdict,
): ShownVerdict => {
  const source =
    query.from.kind === "internet"
      ? PALETTE_KIND_LABEL.internet
      : labelIn(configuration, query.from.id);
  return {
    route: `${source} → ${labelIn(configuration, query.to)}:${query.port}`,
    status: reachability.status,
    statusLabel: STATUS_LABEL[reachability.status],
    stages: shownStagesOf(reachability),
    reason: reachability.status === "unread" ? reachability.reason : null,
  };
};
