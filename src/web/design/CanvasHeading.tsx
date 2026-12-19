import { ResetDiagramButton } from "./ResetDiagramButton.tsx";

export const CanvasTitle = () => (
  <h2>
    <svg
      aria-hidden="true"
      width="25"
      height="25"
      viewBox="0 0 26 26"
      fill="#b8a5ff"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M7 13h6V6h6m-6 7v7h6" fill="none" />
      <circle cx="5" cy="13" r="4" />
      <circle cx="21" cy="6" r="4" fill="#ffd95b" />
      <circle cx="21" cy="20" r="4" fill="#69dfbe" />
    </svg>
    構成図
  </h2>
);

export function CanvasHeading({
  nodes,
  connections,
  hint,
  resetDisabled,
  onReset,
}: {
  nodes: number;
  connections: number;
  resetDisabled: boolean;
  onReset: () => void;
  hint?: string | null;
}) {
  return (
    <div className="canvas-heading">
      <CanvasTitle />
      {hint !== undefined ? (
        <span className="drag-hint" role="status">
          {hint}
        </span>
      ) : (
        nodes > 0 && <span className="drag-hint">枠か「つなぐ」から相手のカードへドラッグ</span>
      )}
      <div className="canvas-actions">
        <span>
          {nodes} 要素 / {connections} 接続
        </span>
        <ResetDiagramButton disabled={resetDisabled} onReset={onReset} />
      </div>
    </div>
  );
}

export const EmptyCanvas = () => (
  <div className="canvas-empty">
    <svg
      viewBox="0 0 160 102"
      width="148"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <ellipse cx="80" cy="86" rx="54" ry="7" fill="#e2dcfa" stroke="none" />
      <path d="M18 30h16M26 22v16M125 55h16m-8-8v16" />
      <path
        d="M47 19q6 17 23 19L109 6 94 49 73 47 53 59Z"
        fill="#ffdb5a"
        transform="translate(10 7)"
      />
      <path d="m63 66 13-26 43-27-36 41-7-14" fill="#fff1a7" />
      <path d="M51 51C6 67 38 93 51 73Q56 66 42 67" strokeDasharray="3 7" />
      <path d="m92 55 12 34 7-13 17 1Z" fill="#ac93ff" />
    </svg>
    <strong>どこにデータを流そう？</strong>
    <p>
      上のサービスをここへドラッグして配置し、
      <br />
      枠か「つなぐ」から相手のカードへドラッグします。
    </p>
  </div>
);
