import { type ComponentKind } from "../../domain/worldBoss/component.ts";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";

type ComponentGlyphProps = { kind: ComponentKind; sizePx: number };

const icons = {
  reception: "lambda",
  tallyWorker: "lambda",
  notifier: "appSync",
  dynamoDbTable: "dynamoDbTable",
  sqsQueue: "sqsQueue",
} as const;

export const ComponentGlyph = ({ kind, sizePx }: ComponentGlyphProps) => {
  if (kind !== "aoiTerminal" && kind !== "renTerminal") {
    return <ServiceGlyph kind={icons[kind]} sizePx={sizePx} />;
  }
  return (
    <svg
      width={sizePx}
      height={sizePx}
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="26" height="26" rx="6" fill="#fff4d2" stroke="none" />
      <rect x="8" y="5" width="12" height="18" rx="2" />
      <path d="M13 20h2" />
    </svg>
  );
};
