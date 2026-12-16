import type {
  EnvironmentThreadShell,
  ThreadStructure,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";
import type { ModelSelection, RunId } from "@t3tools/contracts";
import { currentRunActivity, isToolActivity } from "./runActivity";
import { effortOf } from "./runInsights.logic";
import { cleanTopicText } from "./threadTopics.logic";

// 只比较本会话、同一提供商实例与模型的相近请求，禁止用会话平均值补冷启动。
function taskType(text: string) {
  if (
    /调研|做个|检索|研究|分析|审阅|评审|排查|看看.{0,6}原因|\b(?:review|research|investigate|audit|debug)\b/iu.test(
      text,
    )
  )
    return "investigation";
  if (
    /实现|开发|修改|换成|修复|新建|重构|运行|生成|部署|优化|测试|\b(?:implement|build|test|run|write|create|fix|change|refactor)\b/iu.test(
      text,
    )
  )
    return "action";
  if (/总结|翻译|润色|整理|\b(?:summari[sz]e|translate|rewrite)\b/iu.test(text)) return "rewrite";
  if (/[?？]|怎么|是否|吗|解释|区别|为什么|如何|\b(?:explain|how|why|what)\b/iu.test(text))
    return "answer";
  return null;
}

export interface RunSample {
  readonly model: ModelSelection;
  readonly text: string;
  readonly ms: number;
}

export interface DurationEstimate {
  readonly low: number;
  readonly high: number;
  readonly samples: number;
}

export function estimateFromSimilar(
  current: Pick<RunSample, "model" | "text">,
  recentFirst: readonly RunSample[],
): DurationEstimate | null {
  const kind = taskType(current.text);
  if (!kind) return null;
  const target = current.model;
  const effort = effortOf(target);
  const lengths: number[] = [];
  for (const entry of recentFirst) {
    if (
      entry.model.instanceId !== target.instanceId ||
      entry.model.model !== target.model ||
      effortOf(entry.model) !== effort ||
      !(entry.ms > 0 && Number.isFinite(entry.ms)) ||
      Math.max(20, entry.text.length) > Math.max(20, current.text.length) * 2 ||
      Math.max(20, current.text.length) > Math.max(20, entry.text.length) * 2 ||
      taskType(entry.text) !== kind
    )
      continue;
    lengths.push(entry.ms);
    if (lengths.length === 10) break;
  }
  const samples = lengths.length;
  if (samples < 4) return null;
  lengths.sort((a, b) => a - b);
  const fastest = lengths[0]!;
  const slowest = lengths[samples - 1]!;
  if (slowest <= 27_000) return { low: 0, high: 30, samples };
  // 样本跨越短任务阈值或相差太大时不提示，以免诱使用户等待。
  if (fastest < 30_000 || slowest > 2.5 * fastest || slowest > 3_600_000) return null;
  const step = fastest >= 120_000 ? 60 : 15;
  const low = Math.floor(fastest / (step * 1000)) * step;
  const high = Math.max(low + step, Math.ceil(slowest / (step * 1000)) * step);
  return { low, high, samples };
}

export function estimateThreadRun(
  shell: EnvironmentThreadShell,
  thread: ThreadStructure,
  rows: readonly ThreadStructureVisibleTurnItem[],
  id: RunId,
) {
  const run = thread.runs.findLast((r) => r.id === id);
  if (
    !run ||
    run.completedAt ||
    run.status !== "running" ||
    thread.attempts.some((a) => a.runId === id && a.reason === "retry")
  )
    return null;
  const phase = currentRunActivity(shell, thread);
  switch (phase.kind) {
    case "running":
    case "waiting":
    case "thinking":
    case "writing":
      break;
    default:
      return null;
  }
  const recent = thread.runs
    .filter((r) => r.ordinal < run.ordinal && r.status === "completed" && r.completedAt)
    .slice(-60)
    .reverse();
  if (recent.length < 4) return null;
  const relevant = new Set([id, ...recent.map((r) => r.id)]);
  const prompts = new Map<RunId, string>();
  const excluded = new Set<RunId>();
  for (const { item, visibility } of rows) {
    if (!item.runId || !relevant.has(item.runId) || visibility !== "local") continue;
    if (item.type === "user_message") {
      if (
        item.createdBy !== "user" ||
        item.scheduledTaskId ||
        item.idleCompaction ||
        item.workflowScript ||
        item.senderThreadId ||
        prompts.has(item.runId) ||
        item.attachments.length
      ) {
        excluded.add(item.runId);
      } else {
        prompts.set(item.runId, cleanTopicText(item.text));
      }
    } else if (
      item.type === "approval_request" ||
      item.type === "user_input_request" ||
      item.type === "secret_request" ||
      item.type === "subagent" ||
      (item.runId === id && isToolActivity(item))
    ) {
      excluded.add(item.runId);
    }
  }
  const text = prompts.get(id);
  if (!text || excluded.has(id)) return null;
  const estimate = estimateFromSimilar(
    { text, model: run.modelSelection },
    recent.flatMap((r) => {
      const prior = prompts.get(r.id);
      return !prior || !r.completedAt || excluded.has(r.id)
        ? []
        : [
            {
              text: prior,
              model: r.modelSelection,
              ms: r.completedAt.epochMilliseconds - r.requestedAt.epochMilliseconds,
            },
          ];
    }),
  );
  return estimate ? { ...estimate, start: run.requestedAt.epochMilliseconds } : null;
}

export function estimateVisible(estimate: DurationEstimate, elapsed: number) {
  return elapsed >= 0 && elapsed < estimate.high * 1000;
}
