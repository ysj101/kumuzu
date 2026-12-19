import { useRef } from "react";

type Props = { disabled: boolean; onReset: () => void };

export function ResetDiagramButton({ disabled, onReset }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  function reset() {
    const modal = dialog.current;
    modal?.close();
    onReset();
    modal?.closest(".design-area")?.querySelector(".canvas-scroll")?.scrollTo(0, 0);
  }

  return (
    <>
      <button
        type="button"
        className="quiet reset-diagram"
        aria-label="構成図をリセット"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => dialog.current?.showModal()}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 3v5h5M3 8a7.3 7.3 0 1 1 .6 5.5" />
        </svg>
        リセット
      </button>
      <dialog
        ref={dialog}
        className="reset-dialog"
        aria-labelledby="reset-title"
        aria-describedby="reset-description"
      >
        <h3 id="reset-title">構成図をリセットしますか？</h3>
        <p id="reset-description">
          配置と接続をお題の初期状態に戻します。この操作は取り消せません。
        </p>
        <div>
          <button type="button" className="quiet" onClick={() => dialog.current?.close()}>
            キャンセル
          </button>
          <button type="button" className="primary" onClick={reset}>
            リセットする
          </button>
        </div>
      </dialog>
    </>
  );
}
