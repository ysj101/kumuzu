import { z } from "zod";
import type { Assessment } from "./assessment.ts";

export const names = {
  map: "マップを開く",
  api: "待ち時間を調べる",
  cf: "CloudFront",
  gateway: "API Gateway",
  s3: "S3",
  lambda: "Lambda",
  waf: "AWS WAF",
  dynamoDbTable: "DynamoDB",
};
const node = z.enum(["map", "api", "cf", "gateway", "s3", "lambda", "waf", "dynamoDbTable"]);
export type NodeId = z.infer<typeof node>;
export const targets: Record<NodeId, NodeId[]> = {
  map: ["cf"],
  api: ["cf", "gateway"],
  cf: ["s3", "lambda"],
  gateway: ["lambda", "dynamoDbTable"],
  lambda: ["dynamoDbTable"],
  waf: ["cf", "gateway"],
  s3: [],
  dynamoDbTable: [],
};

export const schema = z
  .object({
    nodes: z.array(node).max(8),
    edges: z.array(z.object({ from: node, to: node })).max(8),
    mapCache: z.boolean(),
    apiCache: z.boolean(),
    block: z.boolean(),
    match: z.enum(["A", "B"]),
    onlyApi: z.boolean(),
    policy: z.boolean(),
    signed: z.boolean(),
    restricted: z.boolean(),
    grant: z.boolean(),
  })
  .refine(
    (d) =>
      new Set(d.nodes).size === d.nodes.length &&
      d.nodes.includes("map") &&
      d.nodes.includes("api") &&
      d.edges.every(
        ({ from, to }, i) =>
          d.nodes.includes(from) &&
          d.nodes.includes(to) &&
          targets[from].includes(to) &&
          !d.edges.slice(0, i).some((e) => e.from === from && (from !== "cf" || e.to === to)),
      ),
  );
export type Diagram = z.infer<typeof schema>;
export const initial: Diagram = {
  nodes: ["map", "api"],
  edges: [],
  mapCache: false,
  apiCache: false,
  block: true,
  match: "B",
  onlyApi: true,
  policy: false,
  signed: false,
  restricted: false,
  grant: false,
};
export function linked(d: Diagram, from: NodeId, to: NodeId) {
  return d.edges.some((e) => e.from === from && e.to === to);
}
export function gap(d: Diagram) {
  if (d.nodes.length === 2) return "構成図に使いたいAWSサービスを配置してください。";
  if (!linked(d, "map", "cf") || !linked(d, "cf", "s3"))
    return "「マップを開く」から CloudFront、S3 の順につないでください。";
  const edge = linked(d, "api", "cf");
  if (!edge && !linked(d, "api", "gateway"))
    return "「待ち時間を調べる」を CloudFront か API Gateway につないでください。";
  if (edge && !linked(d, "cf", "lambda"))
    return "CloudFront から待ち時間を返す Lambda につないでください。";
  if (!edge && !linked(d, "gateway", "lambda") && !linked(d, "gateway", "dynamoDbTable"))
    return "API Gateway を Lambda か DynamoDB につないでください。";
  if (
    (linked(d, "cf", "lambda") || linked(d, "gateway", "lambda")) &&
    !linked(d, "lambda", "dynamoDbTable")
  )
    return "Lambda を DynamoDB につないでください。";
  return null;
}
export const record = z.object({
  second: z.number(),
  visitor: z.enum(["A", "B"]),
  route: z.array(z.string()),
  status: z.union([z.literal(200), z.literal(403)]),
  body: z.string(),
  calls: z.number(),
  reads: z.number(),
  files: z.number(),
});
export type RecordRow = z.infer<typeof record>;
// 記録が途中で切れた場合は、直通先の拒否も含めて未判定にする。
export function report(d: Diagram) {
  const viaEdge = linked(d, "api", "cf");
  const direct =
    (linked(d, "cf", "lambda") ? (viaEdge ? 1 : 2) : 0) +
    (viaEdge && d.edges.some((e) => e.from === "gateway") ? 1 : 0);
  const seconds = [0, 1, 2, 3, 5, ...Array<number>(direct).fill(6)];
  return z
    .array(record)
    .length(seconds.length)
    .refine((rows) =>
      rows.every(
        (r, i) =>
          r.second === seconds[i] &&
          r.visitor === ([0, 2, 5].includes(r.second) ? "A" : "B") &&
          r.route.length > 0,
      ),
    );
}
export function assess(rows: RecordRow[], extra: boolean): Assessment[] {
  const checks: Assessment[] = [];
  function check(id: string, title: string, ok: boolean, reason: string, nextAction: string) {
    checks.push({
      id,
      title,
      status: ok ? "achieved" : "unmet",
      reason,
      ...(ok ? {} : { nextAction }),
    });
  }
  const map = rows.filter((r) => r.second < 2);
  const wait = rows.filter((r) => r.second === 2 || r.second === 5);
  const blocked = rows.filter((r) => r.second === 3 || r.second === 6);
  const summary = (list: RecordRow[]) =>
    list.map((r) => r.visitor + "：" + (r.status === 403 ? "403" : r.body)).join(" → ");
  const delivered = map.length === 2 && map.every((r) => r.status === 200 && r.body === "map-v1");
  check(
    "map",
    "2人ともマップを開ける",
    delivered,
    summary(map),
    "WAF がマップも拒否していないか確認してください。",
  );
  check(
    "fresh",
    "A に最新の待ち時間を返す",
    wait[0]?.body === "10分" && wait[1]?.body === "25分",
    summary(wait),
    wait.some((r) => r.status === 403)
      ? "A に対する拒否理由を記録で確認してください。"
      : "API のキャッシュを確認してください。",
  );
  check(
    "deny",
    "Bからの待ち時間の問い合わせを処理前に拒否する",
    blocked.length > 0 && blocked.every((r) => r.status === 403 && !r.calls && !r.reads),
    summary(blocked),
    blocked.some((r) => r.second === 6 && r.status === 200)
      ? "直通の記録を開き、公開先のアクセス制限を確認してください。"
      : "B の通信経路に拒否ルールを設定してください。",
  );
  if (extra)
    check(
      "cache",
      "マップの取得を1回に減らす",
      delivered && map[0]?.files === 1 && map[1]?.files === 0,
      "S3 からの取得 " + map.reduce((n, r) => n + r.files, 0) + "回",
      "マップを2人に配信し、2回目はキャッシュを使ってください。",
    );
  return checks;
}
