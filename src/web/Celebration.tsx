import { summarize } from "../domain/progress.ts";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Assessment } from "../domain/assessment.ts";
import "./celebration.css";

const titles = {
  basic: "基本要件クリア！",
  extra: "追加要件も達成！",
  race: "発展課題クリア！",
  experiment: "実験成功！",
};

type Props = {
  assessments: readonly Assessment[];
  stage: keyof typeof titles;
  attempt: string | undefined;
};

export function Celebration({ assessments, stage, attempt }: Props) {
  const completion = attempt && summarize(assessments).complete ? stage + ":" + attempt : null;
  // 表示済みの結果を開いたときと、段階を切り替えただけのときは祝わない。
  const previousStage = useRef(stage);
  const seen = useRef(new Set(completion ? [completion] : []));
  const [visible, setVisible] = useState<string | null>(null);

  useEffect(() => {
    const switched = previousStage.current !== stage;
    previousStage.current = stage;
    if (!completion || seen.current.has(completion)) {
      setVisible(null);
      return;
    }
    seen.current.add(completion);
    // 実験の切り替えには新しい実行IDが伴う。開始と成功が同じ描画にまとまっても祝う。
    if (!switched || stage === "experiment") setVisible(completion);
  }, [completion, stage]);

  useEffect(() => {
    if (!visible) return;
    const timeout = window.setTimeout(() => setVisible(null), 3200);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(null);
    };
    window.addEventListener("keydown", dismiss);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("keydown", dismiss);
    };
  }, [visible]);

  const show = visible !== null && visible === completion;
  return createPortal(
    <>
      <div role="status" aria-atomic="true" className="celebration-announcement">
        {show && titles[stage] + " おめでとう！"}
      </div>
      {show && (
        <div className="celebration" key={visible}>
          <div aria-hidden="true" className="celebration-card">
            <svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="currentColor">
              <circle cx="32" cy="32" r="29" fill="#59dabc" strokeWidth="3" />
              <path
                d="M18 32l10 10 19-21"
                strokeWidth="6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <strong>{titles[stage]}</strong>
            おめでとう！
            {Array.from({ length: 16 }, (_, i) => (
              <i key={i} style={{ transform: `rotate(${i * 22.5 + 11.25}deg)` }} />
            ))}
          </div>
          <button
            type="button"
            aria-label="お祝いを閉じる"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setVisible(null)}
          >
            ×
          </button>
        </div>
      )}
    </>,
    document.body,
  );
}
