import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { ActivityLog } from "../../browserAws/activityLog.ts";
import { activeRuntime } from "../runtime/activeRuntime.ts";
import { EXECUTION_MODE_LABEL } from "../runtime/executionMode.ts";
import { terminalLineOf } from "./terminalLine.ts";
import "./terminal.css";

// 末尾からこの距離にいるあいだは、新しい行が来たら末尾へ送る。遡って読んでいるときは動かさない
const FOLLOW_DISTANCE_PX = 24;

const TerminalScreen = ({ activity }: { activity: ActivityLog }) => {
  const entries = useSyncExternalStore(activity.subscribe, activity.entries);
  const screen = useRef<HTMLOListElement>(null);
  const following = useRef(true);

  useLayoutEffect(() => {
    if (screen.current !== null && following.current) {
      screen.current.scrollTop = screen.current.scrollHeight;
    }
  }, [entries]);

  return (
    <ol
      ref={screen}
      className="terminal-screen"
      role="log"
      aria-label={
        activeRuntime().mode === "browser" ? "ブラウザ内の AWS の出来事" : "ローカルの実行記録"
      }
      onScroll={({ currentTarget }) => {
        const { scrollHeight, scrollTop, clientHeight } = currentTarget;
        following.current = scrollHeight - scrollTop - clientHeight <= FOLLOW_DISTANCE_PX;
      }}
    >
      {entries.length === 0 && <li>お題で操作を実行すると、ここに結果が表示されます。</li>}
      {entries.map((entry) => {
        const line = terminalLineOf(entry);
        return (
          <li key={entry.id} className="terminal-line" data-tone={line.tone}>
            <span className="terminal-time">{line.time}</span>
            <span className="terminal-tag">{line.tag}</span>
            <span className="terminal-text">{line.text}</span>
          </li>
        );
      })}
    </ol>
  );
};

export const AwsTerminal = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { activity, mode } = activeRuntime();
  if (!open) {
    return (
      <button type="button" className="terminal-toggle" onClick={() => onOpenChange(true)}>
        ターミナルを開く
      </button>
    );
  }
  return (
    <section className="terminal-panel" aria-labelledby="terminal-heading">
      <header className="terminal-header">
        <h2 id="terminal-heading">ターミナル：{EXECUTION_MODE_LABEL[mode]}</h2>
        <button type="button" onClick={() => onOpenChange(false)}>
          閉じる
        </button>
      </header>
      <TerminalScreen activity={activity} />
    </section>
  );
};
