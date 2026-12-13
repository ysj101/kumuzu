import { useState } from "react";
import {
  activeRuntime,
  executionModeChoices,
  switchExecutionMode,
} from "./runtime/activeRuntime.ts";
import type { ExecutionEnvironment } from "./runtime/executionEnvironment.ts";
import {
  discardedOnLeaving,
  EXECUTION_MODE_LABEL,
  type ExecutionMode,
} from "./runtime/executionMode.ts";
import { useExecutionEnvironment } from "./useExecutionEnvironment.ts";

const EnvironmentStatus = ({ environment }: { environment: ExecutionEnvironment }) => {
  if (environment.state === "checking") {
    return <span>確かめています…</span>;
  }
  if (environment.state === "preparing") {
    return <span>準備中：{environment.stage}</span>;
  }
  if (environment.state === "ready") {
    return <span className="mode-ready">実行できます</span>;
  }
  return (
    <span className="mode-unavailable">
      使えません：{environment.reason}
      {environment.recovery.kind === "command" ? (
        <code>{environment.recovery.command}</code>
      ) : (
        <button type="button" onClick={() => activeRuntime().retry()}>
          再試行
        </button>
      )}
    </span>
  );
};

const SwitchConfirmation = ({
  from,
  to,
  onCancel,
}: {
  from: ExecutionMode;
  to: ExecutionMode;
  onCancel: () => void;
}) => (
  <div className="mode-switch" role="group" aria-label="実行環境の切り替え">
    <p>
      「{EXECUTION_MODE_LABEL[to]}
      」に切り替えると、ページを読み込み直します。次のものは引き継ぎません。
    </p>
    <ul>
      {discardedOnLeaving(from).map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
    <div className="mode-switch-actions">
      <button type="button" className="primary" onClick={() => switchExecutionMode(to)}>
        切り替える
      </button>
      <button type="button" className="quiet" onClick={onCancel}>
        やめる
      </button>
    </div>
  </div>
);

// お題の入口に、いまの実行環境と使えるかどうかを出し、ほかの実行環境へ切り替えられるようにする
export const ExecutionModePanel = () => {
  const { mode } = activeRuntime();
  const environment = useExecutionEnvironment();
  const [target, setTarget] = useState<ExecutionMode | null>(null);
  const others = executionModeChoices().filter((choice) => choice !== mode);

  return (
    <section aria-labelledby="mode-heading" className="mode-panel">
      <h2 id="mode-heading">実行環境</h2>
      <p className="mode-current">
        <strong>{EXECUTION_MODE_LABEL[mode]}</strong>
        <EnvironmentStatus environment={environment} />
      </p>
      {mode === "browser" && (
        <p className="hint" data-lifetime="tab">
          このタブの中だけで動きます。描いた構成、ブラウザ内の AWS
          のリソース、実行の記録は、再読み込み・タブを閉じる・実行環境の切り替えで消え、別のタブとは共有しません。サーバーには何も送りません（初回は
          Python と Moto の取得に少し時間がかかり、2 回目からはブラウザに残したものを使います）。
        </p>
      )}
      {others.length > 0 && target === null && (
        <div className="mode-choices">
          {others.map((other) => (
            <button key={other} type="button" onClick={() => setTarget(other)}>
              {EXECUTION_MODE_LABEL[other]}に切り替える
            </button>
          ))}
        </div>
      )}
      {target !== null && (
        <SwitchConfirmation from={mode} to={target} onCancel={() => setTarget(null)} />
      )}
    </section>
  );
};
