import {
  PALETTE_KIND_LABEL,
  PALETTE_KINDS,
  type ChildKind,
  type PaletteKind,
} from "./placement.ts";
import type { DragHandlers, DragSubject } from "./useAreaDrag.ts";

type AreaPaletteProps = {
  placingKind: ChildKind | null;
  handlersFor: (subject: DragSubject) => DragHandlers;
  onChoose: (kind: PaletteKind, byPointer: boolean) => void;
  onCancelPlacing: () => void;
};

const PLACING_HINT: Record<ChildKind, string> = {
  subnet: "サブネットを置く VPC の「ここに置く」を押してください。",
  ec2Instance: "EC2 インスタンスを置くサブネットの「ここに置く」を押してください。",
};

const PlacingHint = ({ kind, onCancel }: { kind: ChildKind; onCancel: () => void }) => (
  <p className="connecting-hint" role="status">
    {PLACING_HINT[kind]}
    <button type="button" className="quiet" onClick={onCancel}>
      やめる
    </button>
  </p>
);

export const AreaPalette = (props: AreaPaletteProps) => (
  <div className="palette">
    {PALETTE_KINDS.map((kind) => (
      <button
        key={kind}
        type="button"
        className="palette-item area-palette-item"
        title="構成図へドラッグして置きます"
        {...props.handlersFor({ action: "place", kind })}
        // キーボードで押したときは detail が 0。ドラッグのあとに来るクリックだけを無視する
        onClick={(event) => props.onChoose(kind, event.detail !== 0)}
      >
        <span className="area-glyph" data-kind={kind} aria-hidden="true" />
        {PALETTE_KIND_LABEL[kind]}
      </button>
    ))}
    {props.placingKind !== null && (
      <PlacingHint kind={props.placingKind} onCancel={props.onCancelPlacing} />
    )}
  </div>
);
