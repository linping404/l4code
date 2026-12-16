import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2Run,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

type PreviewRun = Pick<OrchestrationV2Run, "id" | "status" | "completedAt">;
type ReadTarget = { readonly runId: RunId; readonly completedAt: string };

/** 只取本会话可见的最终回答，避免把继承的历史、工具进度或半条消息当成答案。 */
export function latestCompletedReply(
  threadId: ThreadId,
  rows: readonly OrchestrationV2ProjectedTurnItem[],
  runs: readonly PreviewRun[],
) {
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index]!;
    const item = row.item;
    if (
      row.sourceThreadId !== threadId ||
      row.visibility === "inherited" ||
      item.type !== "assistant_message" ||
      item.runId === null ||
      item.status !== "completed" ||
      item.streaming ||
      item.delivery === "async" ||
      (item.phase !== undefined && item.phase !== "final_answer")
    ) {
      continue;
    }
    // 正在生成的内容会频繁更新，从末尾找这一条即可，避免逐轮格式化整个会话。
    const run = runs.findLast((candidate) => candidate.id === item.runId);
    if (run?.status !== "completed" || run.completedAt === null) continue;
    if (item.textOmitted || !item.text.trim()) return null;
    return {
      id: item.id,
      runId: item.runId,
      completedAt: DateTime.formatIso(run.completedAt),
      text: item.text,
    };
  }
  return null;
}

export function lastVisibleProgress(
  threadId: ThreadId,
  runId: RunId | null,
  rows: readonly OrchestrationV2ProjectedTurnItem[],
) {
  if (runId === null) return null;
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index]!;
    const item = row.item;
    if (row.sourceThreadId !== threadId || item.runId !== runId || item.status !== "completed") {
      continue;
    }
    if (item.type === "assistant_message" && item.phase === "commentary" && !item.streaming) {
      const progress = item.text.trim().split("\n", 1)[0];
      if (progress) return progress;
    }
    if (
      item.title &&
      (item.type === "command_execution" ||
        item.type === "dynamic_tool" ||
        item.type === "file_change" ||
        item.type === "file_search" ||
        item.type === "web_search")
    )
      return item.title;
  }
  return null;
}

export function previewReadTarget(thread: EnvironmentThreadShell): ReadTarget | null {
  const run = thread.latestRun;
  if (
    run?.status !== "completed" ||
    !run.completedAt ||
    resolveThreadListStatus(thread) !== "ready"
  ) {
    return null;
  }
  return { runId: run.runId, completedAt: run.completedAt };
}

// 已读水位只推进到打开预览时所见的那一轮，不能使用客户端时钟或会话的 updatedAt。
export function previewVisitTime(
  opened: ReadTarget | null,
  reply: ReadTarget | null,
  thread: EnvironmentThreadShell | null,
  localLastVisitedAt: string | undefined,
): string | null {
  if (!opened || !reply || !thread) return null;
  const latest = previewReadTarget(thread);
  if (
    latest?.runId !== opened.runId ||
    latest.completedAt !== opened.completedAt ||
    reply.runId !== opened.runId ||
    reply.completedAt !== opened.completedAt ||
    !hasUnseenCompletion({
      latestRun: thread.latestRun,
      lastVisitedAt: thread.lastVisitedAt === undefined ? localLastVisitedAt : thread.lastVisitedAt,
    })
  )
    return null;
  return opened.completedAt;
}
