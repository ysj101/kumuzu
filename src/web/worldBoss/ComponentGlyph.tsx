import { isLocalComponentKind, type ComponentKind } from "../../domain/worldBoss/component.ts";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";

type ComponentGlyphProps = { kind: ComponentKind; sizePx: number };

// ローカル処理部品は AWS のサービスではないので、AWS のアイコンでは表さない
export const ComponentGlyph = ({ kind, sizePx }: ComponentGlyphProps) => {
  if (!isLocalComponentKind(kind)) {
    return <ServiceGlyph kind={kind} sizePx={sizePx} />;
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
      {kind === "aoiTerminal" || kind === "renTerminal" ? (
        <>
          <rect x="8" y="5" width="12" height="18" rx="2" />
          <path d="M13 20h2" />
        </>
      ) : kind === "reception" ? (
        <path d="M14 5v10m-4-4 4 4 4-4M8 10l-3 7v5h18v-5l-3-7M5 17h5l1 2h6l1-2h5" />
      ) : kind === "tallyWorker" ? (
        <path d="M20 9V6H8l7 8-7 8h12v-3" />
      ) : (
        <path d="M6 19h16l-2-3v-4a6 6 0 0 0-12 0v4zM12 22q2 2 4 0M14 4v2" />
      )}
    </svg>
  );
};
