import { isLocalComponentKind, type ComponentKind } from "../../domain/worldBoss/component.ts";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";

type ComponentGlyphProps = { kind: ComponentKind; sizePx: number };

// ローカル処理部品は AWS のサービスではないので、AWS のアイコンでは表さない
export const ComponentGlyph = ({ kind, sizePx }: ComponentGlyphProps) => {
  if (kind === "sqsQueue") {
    return <ServiceGlyph kind="sqsQueue" sizePx={sizePx} />;
  }
  return (
    <span
      className="text-glyph"
      data-origin={isLocalComponentKind(kind) ? "local" : "aws"}
      style={{ width: sizePx, height: sizePx }}
      aria-hidden="true"
    >
      {isLocalComponentKind(kind) ? "教材" : "DB"}
    </span>
  );
};
