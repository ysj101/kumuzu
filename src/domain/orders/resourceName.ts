import type { DesignNode, ServiceKind } from "./design.ts";

const RESOURCE_NAME_PREFIX = "kumuzu";
const SEPARATOR = "-";
// SQS のキュー名の上限。SNS のトピック名はこれより長く取れるので、短い方に合わせる
const RESOURCE_NAME_MAX_LENGTH = 80;

const FALLBACK_SLUG: Record<ServiceKind, string> = {
  sqsQueue: "queue",
  snsTopic: "topic",
};

const slugOf = (label: string): string =>
  label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, SEPARATOR)
    .replace(/^-+|-+$/g, "");

// 同じ名前を付けた 2 個のノードも別のリソースになるよう、ノードの ID を必ず含める
export const resourceNameOf = (node: Pick<DesignNode, "id" | "kind" | "label">): string => {
  const fixedLength = RESOURCE_NAME_PREFIX.length + node.id.length + SEPARATOR.length * 2;
  const slug = slugOf(node.label)
    .slice(0, RESOURCE_NAME_MAX_LENGTH - fixedLength)
    .replace(/-+$/, "");
  return [RESOURCE_NAME_PREFIX, slug === "" ? FALLBACK_SLUG[node.kind] : slug, node.id].join(
    SEPARATOR,
  );
};
