import { useState } from "react";

export const Brand = ({ onHome }: { onHome: () => void }) => (
  <button type="button" className="wordmark" onClick={onHome} aria-label="KUZUMU トップに戻る">
    <svg
      width="40"
      height="42"
      viewBox="0 0 40 42"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinejoin="round"
    >
      <path fill="#ffbd38" d="M2 12 20 3 38 12V30L20 39 2 30Z" />
      <path fill="#8564ff" d="M2 12 20 21V39L2 30Z" />
      <path fill="#59dabc" d="M20 21 38 12V30L20 39Z" />
      <ellipse cx="20" cy="10" rx="7" ry="3.5" fill="#fff2af" />
    </svg>
    KUZUMU
  </button>
);

const palettes = {
  violet: ["#b6a1ff", "#906dfb", "#6542dc"],
  mint: ["#a0f7df", "#56dfba", "#1bb698"],
  gold: ["#fff08a", "#ffcd39", "#ff9335"],
  pink: ["#ffb4c7", "#ff86aa", "#ed5686"],
};

type Color = keyof typeof palettes;

function Block({
  color,
  x,
  y,
  scale = 1,
  face = false,
  label,
  flip = false,
}: {
  color: Color;
  x: number;
  y: number;
  scale?: number;
  face?: boolean;
  label: string;
  flip?: boolean;
}) {
  const [top, front, side] = palettes[color];
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path fill="#211c4933" stroke="none" d="M-94 11 5-38 114 15 13 67Z" />
      <path fill={side} d="M-100-92 0-142 100-92V0L0 50-100 0Z" />
      <path fill={front} d="M-100-92 0-42V50L-100 0Z" />
      <path fill={top} d="M-100-92 0-142 100-92 0-42Z" />
      <path d="M-90-91-1-47 89-92" stroke="white" opacity=".7" fill="none" strokeWidth="4" />
      {[
        [0, -117],
        [-49, -92],
        [49, -92],
        [0, -67],
      ].map(([cx, cy], i) => (
        <g key={i} transform={`translate(${cx} ${cy})`} strokeWidth="2.8">
          <path d="M-21-10V0a21 10 0 0 0 42 0v-10Z" fill={front} />
          <ellipse rx="21" ry="10" cy="-10" fill={top} />
          <path d="M-13-12q8-5 18-4" stroke="white" opacity=".8" fill="none" />
        </g>
      ))}
      {face && (
        <g transform="translate(-50 -19) skewY(26.565)" fill="currentColor" stroke="none">
          <g className="eyes">
            <rect x="-29" y="-15" width="11" height="23" rx="6" />
            <rect x="18" y="-15" width="11" height="23" rx="6" />
          </g>
          <path d="M-10 8Q0 23 10 8" stroke="currentColor" strokeWidth="4" fill="none" />
          <path d="M-38 11h11m54 0h11" stroke="#ffa3c6" strokeWidth="6" />
        </g>
      )}
      <g transform={flip ? "translate(-50 -18) skewY(26.565)" : "translate(50 -18) skewY(-26.565)"}>
        <rect x="-39" y="-21" width="78" height="42" rx="9" fill="#fffdf4" strokeWidth="3" />
        <text
          textAnchor="middle"
          y="9"
          fontFamily="Arial,sans-serif"
          fontWeight="900"
          fontSize="26"
          stroke="none"
          fill="currentColor"
        >
          {label}
        </text>
      </g>
      {!face && (
        <g
          transform={flip ? "translate(50 -18) skewY(-26.565)" : "translate(-50 -18) skewY(26.565)"}
        >
          <path d="M-25-12H25M-25 0H25M-25 12H25" strokeWidth="6" />
        </g>
      )}
    </g>
  );
}

const routes = ["M310 175 127 267", "M330 175 513 267"];
export function Workshop() {
  const [run, setRun] = useState(0);
  return (
    <figure className="workshop">
      <button
        className="demo"
        type="button"
        onClick={() => setRun(run + 1)}
        aria-label="デモ再生。お客さんから注文を受け、Webサーバーが注文DBに保存する"
      >
        <svg
          viewBox="0 0 640 500"
          aria-hidden="true"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinejoin="round"
          strokeLinecap="round"
          fill="none"
        >
          <path
            fill="#ffdf4c"
            d="M114 67Q116 102 149 106Q117 108 114 145Q110 109 79 106Q111 100 114 67Z"
          />
          <path
            fill="#ff8faa"
            d="M565 178Q569 199 587 200Q568 203 565 224Q562 203 542 200Q563 197 565 178Z"
          />
          <path
            d="M447 102q66-68 97-23c21 34-59 39-38-4q11-22 62-26"
            strokeWidth="3"
            strokeDasharray="7 10"
          />
          <path d="M557 36 597 39 574 71 572 53Z" fill="#64dfbd" />
          <path d="m572 53 25-14" />
          <path
            d="M39 316 295 191Q320 180 345 191L601 316V335Q601 344 588 351L344 472Q320 484 296 472L52 351Q39 344 39 335Z"
            fill="#b0a7de"
          />
          <path
            d="M43 308 295 183Q320 171 345 183L597 308Q613 318 588 331L344 452Q320 464 296 452L52 331Q27 318 43 308Z"
            fill="#fffdf7"
          />
          <path
            stroke="#dcd7ea"
            strokeWidth="2"
            d="M102 280 384 421M177 243 459 384M251 206 533 347M539 280 257 421M464 243 182 384M390 206 108 347"
          />
          <path d="M132 313 320 406 508 313" strokeWidth="3" strokeDasharray="7 10" />
          {routes.map((d) => (
            <g key={d}>
              <path d={d} strokeWidth="19" />
              <path d={d} stroke="#ffbd42" strokeWidth="11" />
            </g>
          ))}
          <g key={run} className={run ? "playing" : undefined}>
            <g className="server">
              <Block color="violet" x={320} y={203} scale={1.16} face label="EC2" />
            </g>
            <g className="sender">
              <Block color="gold" x={137} y={322} scale={0.79} flip label="注文" />
            </g>
            <g className="receiver">
              <Block color="mint" x={503} y={322} scale={0.79} label="RDS" />
            </g>
            {[false, true].map((right) => (
              <g key={String(right)} transform={right ? "translate(640 0) scale(-1 1)" : undefined}>
                <g className={right ? "packet save" : "packet order"}>
                  <g transform="translate(218 246) rotate(-22)" strokeWidth="3">
                    <rect x="-24" y="-17" width="48" height="34" rx="5" fill="#ff94b4" />
                    <path d="m-22-13 22 17 22-17" fill="#ffc8d8" />
                  </g>
                </g>
              </g>
            ))}
          </g>
          <g className="switch">
            <path d="M268 378v14a52 26 0 0 0 104 0v-14" fill="#c24775" />
            <ellipse cx="320" cy="378" rx="52" ry="26" fill="#ff91ad" />
            <path d="M307 365 343 378 307 391Z" fill="currentColor" strokeWidth="3" />
          </g>
          <path d="M282 356l-11-10m35 1-3-16m28 16 6-12" strokeWidth="4" />
          <path d="M46 151 58 177 78 168 66 142Z" fill="#bca3ff" strokeWidth="3" />
          <path d="M477 405v34m-17-17h34M137 397v22m-11-11h22" />
        </svg>
      </button>
      <figcaption aria-live="polite">
        お客さん → Webサーバー（EC2）→ 注文DB（RDS）
        <span role="status">{run > 0 && `デモ ${run}回目。注文を保存しました。`}</span>
      </figcaption>
    </figure>
  );
}

export function StepArt({ index }: { index: number }) {
  return (
    <svg
      viewBox="0 0 100 90"
      width="90"
      height="81"
      stroke="currentColor"
      strokeWidth="3"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {index === 0 ? (
        <g transform="rotate(-10 50 45)">
          <rect x="26" y="14" width="55" height="69" rx="7" fill="#ffac43" />
          <rect x="19" y="8" width="55" height="69" rx="7" fill="#fffdf4" />
          <rect x="33" y="4" width="27" height="12" rx="4" fill="#ffdc54" />
          <path d="M31 32h31M31 44h25M31 56h14" />
          <path d="m53 60 29-30 9 9-30 29-13 4Z" fill="#b598ff" />
        </g>
      ) : index === 1 ? (
        <g strokeWidth="7">
          <Block color="violet" x={64} y={49} scale={0.31} face label="EC2" />
          <Block color="mint" x={32} y={68} scale={0.29} flip label="RDS" />
        </g>
      ) : (
        <g transform="rotate(9 50 45)">
          <path d="M7 36H24M15 48h10M6 60h22" />
          <rect x="31" y="24" width="58" height="43" rx="6" fill="#ff97ba" />
          <path d="m33 27 27 20 27-20" fill="#ffc4d6" />
          <path d="M67 7v9M82 18l7-7" />
        </g>
      )}
    </svg>
  );
}
