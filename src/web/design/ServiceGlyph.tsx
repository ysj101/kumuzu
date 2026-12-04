import type { ServiceKind } from "../../domain/design.ts";

const GLYPH_SIZE = 28;

const QueueShape = () => (
  <>
    <rect
      x="3"
      y="7"
      width="22"
      height="14"
      rx="2"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    />
    <path d="M9 11v6M14 11v6M19 11v6" stroke="currentColor" strokeWidth="2" />
  </>
);

const TopicShape = () => (
  <>
    <circle cx="8" cy="14" r="3.5" fill="currentColor" />
    <path
      d="M11 14h6M17 14l5-7M17 14l5 7M17 14h7"
      stroke="currentColor"
      strokeWidth="2"
      fill="none"
    />
  </>
);

export const ServiceGlyph = ({ kind }: { kind: ServiceKind }) => (
  <svg
    className="service-glyph"
    width={GLYPH_SIZE}
    height={GLYPH_SIZE}
    viewBox="0 0 28 28"
    aria-hidden="true"
  >
    {kind === "sqsQueue" ? <QueueShape /> : <TopicShape />}
  </svg>
);
