import {
  IsoDateTime,
  ProviderThreadId,
  ThreadId,
  TrimmedNonEmptyString,
} from "@t3tools/contracts/baseSchemas";
import {
  isDelegatedAppThread,
  isOrchestrationV2WorkActive,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Schema from "effect/Schema";
import { isActiveRun } from "./CommandPolicy.ts";

export const CodexArchiveInput = Schema.Struct({
  threadId: ThreadId,
  providerThreadId: ProviderThreadId,
  providerInstanceId: ProviderInstanceId,
  nativeId: TrimmedNonEmptyString,
  home: TrimmedNonEmptyString,
  lastTurnId: TrimmedNonEmptyString,
  archivedAt: IsoDateTime,
});
export type CodexArchiveInput = typeof CodexArchiveInput.Type;

export function codexArchiveBinding(
  projection: Pick<
    OrchestrationV2ThreadProjection,
    "thread" | "providerThreads" | "runs" | "runtimeRequests" | "subagents"
  >,
): Omit<CodexArchiveInput, "archivedAt" | "lastTurnId"> | undefined {
  const { thread, providerThreads, runs, runtimeRequests, subagents } = projection;
  if (
    thread.deletedAt !== null ||
    thread.historyOrigin === "v1_import" ||
    isDelegatedAppThread(thread) ||
    runs.some((run) => run.status === "queued" || isActiveRun(run)) ||
    runtimeRequests.some((request) => request.status === "pending") ||
    subagents.some((task) => isOrchestrationV2WorkActive(task.status)) ||
    providerThreads.some((native) => (native.pendingBackgroundTasks?.length ?? 0) > 0)
  ) {
    return undefined;
  }
  const native = providerThreads.find(
    (candidate) => candidate.id === thread.activeProviderThreadId,
  );
  const creation = native?.nativeMetadata?.codexCreation;
  if (
    native === undefined ||
    native.driver !== "codex" ||
    native.status === "active" ||
    native.goal?.status === "active" ||
    native.appThreadId !== thread.id ||
    native.ownerNodeId !== null ||
    native.providerInstanceId !== thread.providerInstanceId ||
    native.nativeThreadRef?.driver !== "codex" ||
    native.nativeThreadRef.strength !== "strong" ||
    creation === undefined ||
    creation.threadId !== thread.id ||
    creation.providerInstanceId !== native.providerInstanceId ||
    creation.nativeId !== native.nativeThreadRef.nativeId
  ) {
    return undefined;
  }
  return {
    threadId: thread.id,
    providerThreadId: native.id,
    providerInstanceId: native.providerInstanceId,
    nativeId: creation.nativeId,
    home: creation.home,
  };
}

export function codexArchiveLastTurnId(
  binding: Pick<CodexArchiveInput, "providerThreadId" | "nativeId">,
  turn: OrchestrationV2ProviderTurn | undefined,
): string | undefined {
  if (
    turn === undefined ||
    turn.providerThreadId !== binding.providerThreadId ||
    turn.completedAt === null ||
    turn.status === "pending" ||
    turn.status === "running" ||
    turn.promptDropped ||
    (turn.nativeThreadRef !== undefined &&
      (turn.nativeThreadRef.driver !== "codex" ||
        turn.nativeThreadRef.nativeId !== binding.nativeId)) ||
    turn.nativeTurnRef?.driver !== "codex" ||
    turn.nativeTurnRef.strength !== "strong"
  ) {
    return undefined;
  }
  return turn.nativeTurnRef.nativeId ?? undefined;
}
