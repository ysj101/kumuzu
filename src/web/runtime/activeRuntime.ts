import { createBrowserRuntime } from "./browserRuntime.ts";
import {
  availableExecutionModes,
  EXECUTION_MODE_QUERY_KEY,
  selectExecutionMode,
  type ExecutionMode,
} from "./executionMode.ts";
import { createLocalRuntime } from "./localRuntime.ts";
import type { Runtime } from "./runtime.ts";

const choices = availableExecutionModes(import.meta.env.VITE_KUMUZU_STATIC_SITE === "true");

const selectedMode = selectExecutionMode(
  window.location.search,
  import.meta.env.VITE_KUMUZU_MODE,
  choices,
);

const runtime: Runtime =
  selectedMode === "browser" ? createBrowserRuntime() : createLocalRuntime(window.location.origin);

export const activeRuntime = (): Runtime => runtime;

export const executionModeChoices = (): ExecutionMode[] => choices;

// ページを読み込み直して切り替える。切り替える前の依頼の応答は、新しいページには届かない
export const switchExecutionMode = (mode: ExecutionMode): void => {
  const url = new URL(window.location.href);
  url.searchParams.set(EXECUTION_MODE_QUERY_KEY, mode);
  window.location.assign(url);
};
