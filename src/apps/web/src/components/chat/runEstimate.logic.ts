import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2Run,
} from "@t3tools/contracts/orchestrationV2";
import { isToolActivity } from "./runActivity";
import { effortOf } from "./runInsights.logic";
import { policy, progressScores, startScores } from "./runEstimate.model";

export const minute = 60_000;
type Request = Omit<Parameters<typeof startScores>[0], "ready">;
export interface RunSignals {
  request: Request | null;
  blocked: boolean;
  tool: boolean;
  commentary: boolean;
  progress: { text: string; started: number | null } | null;
  answer: boolean;
  streaming: boolean;
}

export function runSignals(
  run: OrchestrationV2Run,
  thread: {
    readonly attempts: readonly Pick<ThreadStructure["attempts"][number], "runId" | "reason">[];
    readonly turnItems: ThreadStructure["turnItems"];
  },
  rows: readonly OrchestrationV2ProjectedTurnItem[],
): RunSignals {
  const signals: RunSignals = {
    request: null,
    blocked: thread.attempts.some((a) => a.runId === run.id && a.reason !== "initial"),
    tool: false,
    commentary: false,
    progress: null,
    answer: false,
    streaming: false,
  };
  // 展示层会折叠部分错误和请求，阻断事件从本轮原始条目读取。
  for (const item of thread.turnItems) {
    if (item.runId !== run.id) continue;
    switch (item.type) {
      case "user_message":
        if (
          item.messageId !== run.userMessageId ||
          item.createdBy !== "user" ||
          item.inputIntent === "steer" ||
          item.inputIntent === "promoted_queued_to_steer" ||
          item.scheduledTaskId ||
          item.idleCompaction ||
          item.workflowScript ||
          item.senderThreadId
        ) {
          signals.blocked = true;
        } else {
          signals.request = {
            text: item.text,
            first: run.ordinal === 1,
            attachment: item.attachments.length > 0,
            heavy: /^(xhigh|max|ultra|persistent)$/i.test(effortOf(run.modelSelection) ?? ""),
          };
        }
        break;
      case "approval_request":
      case "user_input_request":
      case "secret_request":
      case "link_request":
      case "handoff_request":
      case "feedback_request":
      case "subagent":
      case "file_change":
      case "run_interrupt_request":
      case "run_interrupt_result":
      case "error":
        signals.blocked = true;
        break;
      default:
        if (isToolActivity(item)) signals.tool = true;
    }
  }
  for (const { item, visibility } of rows) {
    if (
      visibility !== "local" ||
      item.runId !== run.id ||
      item.type !== "assistant_message" ||
      item.delivery === "async"
    )
      continue;
    if (item.phase === "commentary") {
      if (
        !signals.commentary &&
        !item.streaming &&
        item.status === "completed" &&
        item.text.trim()
      ) {
        signals.progress = {
          text: item.text,
          started: item.startedAt
            ? item.startedAt.epochMilliseconds - run.requestedAt.epochMilliseconds
            : null,
        };
      }
      signals.commentary = true;
    } else {
      signals.answer = true;
      if (item.phase === "final_answer" && item.streaming && item.text.trim()) {
        signals.streaming = true;
      }
    }
  }
  return signals;
}

export type Decision = "start" | "progress" | "answer" | "slow";
export interface Prediction {
  ready?: number;
  quiet?: boolean;
  progressSeen?: boolean;
  decision?: Decision;
}

export function predictsFast(decision: Decision | undefined) {
  return decision !== undefined && decision !== "slow";
}

// 每次只消化已到达的信号。静默定时器可能因窗口休眠晚到，先结算已经跨过的截止点。
export function advancePrediction(
  previous: Prediction,
  signals: RunSignals,
  at: number,
): Prediction {
  if (previous.decision) return previous;
  if (signals.blocked || at >= policy.stop || (previous.quiet && at > policy.quiet)) {
    return { decision: "slow" };
  }
  const state = { ...previous };
  if (signals.tool || signals.commentary || signals.answer) state.quiet = false;
  if (signals.streaming) return { decision: "answer" };
  const request = signals.request;
  if (request && state.ready === undefined) {
    state.ready = at;
    if (!signals.tool && !signals.commentary && !signals.answer && at <= policy.quiet) {
      const { start, startWork } = startScores({ ...request, ready: at });
      const combined = policy.alpha * start + (1 - policy.alpha) * startWork;
      if (at <= policy.t0) {
        if (!request.heavy && start >= policy.high) return { decision: "start" };
        if (combined < policy.negative) return { decision: "slow" };
      }
      state.quiet = combined < policy.silent;
    }
  }
  if (state.quiet && at >= policy.quiet) return { decision: "slow" };
  if (signals.progress && !state.progressSeen) {
    state.progressSeen = true;
    if (
      request &&
      state.ready !== undefined &&
      !signals.tool &&
      !signals.answer &&
      at <= policy.t1
    ) {
      const { text, started } = signals.progress;
      const { progress, progressWork } = progressScores(
        { ...request, ready: state.ready },
        { text, at, dur: started === null ? 0 : Math.max(0, at - started) },
      );
      if (progress >= policy.allow && progressWork >= policy.check) return { decision: "progress" };
      if (progressWork < policy.slow && progress < policy.veto) return { decision: "slow" };
    }
  }
  return state;
}
