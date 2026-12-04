import type { ServiceKind } from "../../domain/design.ts";
import snsTopicIconUrl from "./icons/Arch_Amazon-Simple-Notification-Service_48.svg";
import sqsQueueIconUrl from "./icons/Arch_Amazon-Simple-Queue-Service_48.svg";

const GLYPH_SIZE_PX = 28;

const SERVICE_ICON_URL: Record<ServiceKind, string> = {
  sqsQueue: sqsQueueIconUrl,
  snsTopic: snsTopicIconUrl,
};

// 隣にサービス名の文字があるので alt は空。draggable を切らないと、絵の上から始めたドラッグが画像の持ち出しになる
export const ServiceGlyph = ({ kind }: { kind: ServiceKind }) => (
  <img
    className="service-glyph"
    src={SERVICE_ICON_URL[kind]}
    width={GLYPH_SIZE_PX}
    height={GLYPH_SIZE_PX}
    alt=""
    draggable={false}
  />
);
