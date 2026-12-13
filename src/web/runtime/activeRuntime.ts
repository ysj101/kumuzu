import { createBrowserRuntime } from "./browserRuntime.ts";
import { selectExecutionMode } from "./executionMode.ts";
import { createLocalRuntime } from "./localRuntime.ts";
import type { Runtime } from "./runtime.ts";

const selectedMode = selectExecutionMode(window.location.search, import.meta.env.VITE_KUMUZU_MODE);

const runtime: Runtime =
  selectedMode === "browser" ? createBrowserRuntime() : createLocalRuntime(window.location.origin);

export const activeRuntime = (): Runtime => runtime;
