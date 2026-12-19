import { isLocalComponentKind, type ComponentKind } from "../../domain/worldBoss/component.ts";
import { ServiceGlyph } from "../design/ServiceGlyph.tsx";

type ComponentGlyphProps = { kind: ComponentKind; sizePx: number };

// ローカル処理部品は AWS のサービスではないので、AWS のアイコンでは表さない
export const ComponentGlyph = ({ kind, sizePx }: ComponentGlyphProps) => {
  if (!isLocalComponentKind(kind)) {
    return <ServiceGlyph kind={kind} sizePx={sizePx} />;
  }
  return (
    <span
      className="text-glyph"
      data-origin="local"
      style={{ width: sizePx, height: sizePx }}
      aria-hidden="true"
    >
      教材
    </span>
  );
};
