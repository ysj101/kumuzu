import { useEffect, useRef } from "react";
import { instructions, type GuideStep } from "./guideProgress.ts";
import "./guide.css";

export const OrderGuide = ({
  step,
  onChangeStep,
}: {
  step: GuideStep;
  onChangeStep: (followUp: boolean) => void;
}) => {
  const header = useRef<HTMLElement>(null);
  const [number, title, hint] = instructions[step];
  const done = step === "complete";
  useEffect(() => {
    const banner = header.current;
    if (!banner) return;
    if (step === "complete") {
      window.scrollTo(0, 0);
      return;
    }
    const target = banner.parentElement?.querySelector<HTMLElement>("[data-highlight=true]");
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (
      rect.top < banner.offsetHeight + 12 ||
      rect.bottom > window.innerHeight - 65 ||
      (step === "sqsQueue" && window.innerWidth <= 960)
    )
      target.scrollIntoView({
        block: step === "snsTopic" || step === "sqsQueue" ? "start" : "center",
        inline: "nearest",
      });
  }, [step]);
  return (
    <header ref={header} className="order-guide">
      <div role="status">
        <strong>{done ? "✓ 完了" : number + " / 5"}</strong>
        <div>
          <h1>{title}</h1>
          <p>{hint}</p>
        </div>
      </div>
      <div className="guide-actions">
        {done && (
          <button type="button" className="primary" onClick={() => onChangeStep(true)}>
            実際にやってみよう →
          </button>
        )}
        <button type="button" className="quiet" onClick={() => onChangeStep(false)}>
          {done ? "今の構成を自由に編集" : "ガイドを終了"}
        </button>
      </div>
    </header>
  );
};
