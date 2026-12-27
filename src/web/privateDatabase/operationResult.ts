import type { PrivateDatabaseApplyResult } from "../../domain/privateDatabase/applyResult.ts";
import type { PrivateDatabaseReadBack } from "../../domain/privateDatabase/readBack.ts";
export const applyFailed = (result: PrivateDatabaseApplyResult) =>
  !!result.moduleLoadFailed ||
  result.steps.some((s) => s.outcome === "failed") ||
  Object.values(result.elements).some((e) => e.status === "failed");
export const readFailed = (result: PrivateDatabaseReadBack) =>
  applyFailed(result.applied) || Object.values(result.servers).some((s) => s.status === "unread");
