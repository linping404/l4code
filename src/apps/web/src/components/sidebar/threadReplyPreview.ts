import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import type { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";

type PreviewRun = Pick<OrchestrationV2Run, "id" | "status" | "completedAt">;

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
