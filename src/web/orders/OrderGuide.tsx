import { instructions, type GuideStep } from "./guideProgress.ts";
import type { Challenge } from "../../domain/challenge.ts";
import "./guide.css";

export const OrderGuide = ({
  step,
  challenge,
  onRead,
  onChangeStep,
}: {
  step: GuideStep;
  challenge: Pick<Challenge, "goal" | "constraints">;
  onRead: () => void;
  onChangeStep: (followUp: boolean) => void;
}) => {
  const [number, title, hint] = instructions[step];
  const done = step === "complete";
  return (
    <header className="order-guide">
      <div role="status">
        <strong>{done ? "✓ 完了" : number + " / " + instructions.complete[0]}</strong>
        <div>
          <h1>{title}</h1>
          {step === "requirements" ? (
            <>
              <p>{challenge.goal}</p>
              <ul>
                {challenge.constraints.map((constraint) => (
                  <li key={constraint}>{constraint}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>{hint}</p>
          )}
        </div>
      </div>
      <div className="guide-actions">
        {step === "requirements" && (
          <button type="button" id="guide-next" className="primary" onClick={onRead}>
            次へ →
          </button>
        )}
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
