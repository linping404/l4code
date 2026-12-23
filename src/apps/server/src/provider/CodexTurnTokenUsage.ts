import type { TurnTokenUsage } from "@t3tools/contracts";
import type * as EffectCodexSchema from "effect-codex-app-server/schema";
import { requestTiming, sumOutputTimings, type OutputTiming } from "@t3tools/shared/outputTiming";
import type { RequestUsage } from "../usage/TurnPricing.ts";

type CodexCumulativeTokenUsage = {
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheCreationTokens?: number;
  readonly outputTokens: number;
  readonly reasoningTokens: number;
};

interface CodexTurnTokenUsageAccumulator {
  readonly requests: RequestUsage[];
  timing?: OutputTiming | undefined;
  boundary?: number | undefined;
  outputEnd?: number | undefined;
  toolStart?: number | undefined;
  toolEnd?: number | undefined;
  inputTokens: number;
  cachedInputTokens: number;
  cacheCreationTokens: number | undefined;
  outputTokens: number;
  reasoningTokens: number;
  observed: boolean;
  hasSubagents: boolean;
}

export interface CodexTurnTokenUsageState {
  baseline: CodexCumulativeTokenUsage | undefined;
  activeTurnId: string | undefined;
  readonly byTurnId: Map<string, CodexTurnTokenUsageAccumulator>;
}

function codexTokenUsageBreakdown(
  usage: EffectCodexSchema.V2ThreadTokenUsageUpdatedNotification__TokenUsageBreakdown,
): CodexCumulativeTokenUsage {
  return {
    inputTokens: usage.inputTokens,
    cachedInputTokens: usage.cachedInputTokens,
    ...(usage.cacheWriteInputTokens !== undefined
      ? { cacheCreationTokens: usage.cacheWriteInputTokens }
      : {}),
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningOutputTokens,
  };
}

export function makeCodexTurnTokenUsageState(): CodexTurnTokenUsageState {
  return {
    baseline: undefined,
    activeTurnId: undefined,
    byTurnId: new Map(),
  };
}

export function getCodexTurnAccumulator(
  state: CodexTurnTokenUsageState,
  turnId: string,
): CodexTurnTokenUsageAccumulator {
  const existing = state.byTurnId.get(turnId);
  if (existing) return existing;
  const created: CodexTurnTokenUsageAccumulator = {
    requests: [],
    inputTokens: 0,
    cachedInputTokens: 0,
    cacheCreationTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    observed: false,
    hasSubagents: false,
  };
  state.byTurnId.set(turnId, created);
  return created;
}

// 同一个 turn 的用量通知可能迟于工具返回。单独保留本次输出终点和下次请求起点。
export function observeCodexTiming(
  state: CodexTurnTokenUsageState,
  turnId: string,
  type: string,
  phase: "start" | "end",
  at: number,
) {
  const acc = state.byTurnId.get(turnId);
  if (!acc || state.activeTurnId !== turnId || !Number.isSafeInteger(at) || at <= 0) return;
  if (type === "userMessage" || type === "contextCompaction") {
    acc.boundary = Math.max(acc.boundary ?? 0, at);
    acc.outputEnd = acc.toolStart = acc.toolEnd = undefined;
  } else if (type === "agentMessage" || type === "reasoning" || type === "plan") {
    if (phase === "end") acc.outputEnd = Math.max(acc.outputEnd ?? 0, at);
  } else if (
    [
      "commandExecution",
      "fileChange",
      "mcpToolCall",
      "dynamicToolCall",
      "collabAgentToolCall",
      "webSearch",
      "imageView",
      "imageGeneration",
      "sleep",
    ].includes(type)
  ) {
    if (phase === "start") acc.toolStart = Math.min(acc.toolStart ?? at, at);
    else if (acc.toolStart !== undefined) acc.toolEnd = Math.max(acc.toolEnd ?? 0, at);
    else acc.boundary = Math.max(acc.boundary ?? 0, at);
  }
}

function codexCountersRegressed(
  previous: CodexCumulativeTokenUsage,
  current: CodexCumulativeTokenUsage,
): boolean {
  return (
    current.inputTokens < previous.inputTokens ||
    current.cachedInputTokens < previous.cachedInputTokens ||
    current.outputTokens < previous.outputTokens ||
    current.reasoningTokens < previous.reasoningTokens
  );
}

/** total is thread-wide; last covers the newest model response. */
function codexTurnTokenUsageDelta(
  previous: CodexCumulativeTokenUsage | undefined,
  current: CodexCumulativeTokenUsage,
  last: CodexCumulativeTokenUsage,
): CodexCumulativeTokenUsage {
  if (previous === undefined || codexCountersRegressed(previous, current)) {
    return last;
  }
  return {
    inputTokens: current.inputTokens - previous.inputTokens,
    cachedInputTokens: current.cachedInputTokens - previous.cachedInputTokens,
    ...(current.cacheCreationTokens !== undefined &&
    previous.cacheCreationTokens !== undefined &&
    current.cacheCreationTokens >= previous.cacheCreationTokens
      ? { cacheCreationTokens: current.cacheCreationTokens - previous.cacheCreationTokens }
      : {}),
    outputTokens: current.outputTokens - previous.outputTokens,
    reasoningTokens: current.reasoningTokens - previous.reasoningTokens,
  };
}

export function accumulateCodexTurnTokenUsage(
  state: CodexTurnTokenUsageState,
  turnId: string,
  usage: EffectCodexSchema.V2ThreadTokenUsageUpdatedNotification["tokenUsage"],
  attribution?: Pick<RequestUsage, "model" | "speed">,
): void {
  const current = codexTokenUsageBreakdown(usage.total);
  if (state.activeTurnId !== turnId) {
    // A resumed thread can seed its baseline from a finished turn. Once the current turn has
    // recorded usage, a lower total from another turn is stale, not a reset of the current turn.
    if (
      state.activeTurnId !== undefined &&
      state.byTurnId.get(state.activeTurnId)?.observed &&
      state.baseline !== undefined &&
      codexCountersRegressed(state.baseline, current)
    ) {
      return;
    }
    state.baseline = current;
    return;
  }

  const accumulator = getCodexTurnAccumulator(state, turnId);
  const previous = state.baseline;
  const delta = codexTurnTokenUsageDelta(
    state.baseline,
    current,
    codexTokenUsageBreakdown(usage.last),
  );
  state.baseline = current;

  if (
    delta.inputTokens > 0 ||
    delta.cachedInputTokens > 0 ||
    delta.outputTokens > 0 ||
    delta.reasoningTokens > 0
  ) {
    accumulator.observed = true;
    const last = codexTokenUsageBreakdown(usage.last);
    // total 可能一次追上多次调用。仅以 last 作为单次请求，并在定价前核对总量。
    accumulator.requests.push({ ...last, ...attribution });
    const end = accumulator.toolStart ?? accumulator.outputEnd;
    const start = accumulator.boundary;
    // total 追赶、重置、重放或工具跨过输出区间时，不把整段时间归给 last。
    const matched =
      current.outputTokens - (previous?.outputTokens ?? 0) === last.outputTokens &&
      current.inputTokens - (previous?.inputTokens ?? 0) === last.inputTokens;
    if (
      matched &&
      start !== undefined &&
      end !== undefined &&
      (accumulator.outputEnd ?? 0) <= end
    ) {
      accumulator.timing = sumOutputTimings([
        accumulator.timing,
        requestTiming(last.outputTokens, end - start, true),
      ]);
    }
    accumulator.boundary =
      Math.max(end ?? 0, accumulator.toolEnd ?? 0, accumulator.outputEnd ?? 0) || undefined;
    accumulator.outputEnd = accumulator.toolStart = accumulator.toolEnd = undefined;
  }
  accumulator.inputTokens += delta.inputTokens;
  accumulator.cachedInputTokens += delta.cachedInputTokens;
  accumulator.outputTokens += delta.outputTokens;
  accumulator.reasoningTokens += delta.reasoningTokens;
  if (delta.cacheCreationTokens === undefined) {
    accumulator.cacheCreationTokens = undefined;
  } else if (accumulator.cacheCreationTokens !== undefined) {
    accumulator.cacheCreationTokens += delta.cacheCreationTokens;
  }
}

/** `model` is the thread model Codex last reported, which a reroute replaces. */
export function completeCodexTurnTokenUsage(
  state: CodexTurnTokenUsageState,
  turnId: string,
  completed: boolean,
  model?: string,
): TurnTokenUsage {
  const usage = state.byTurnId.get(turnId);
  state.byTurnId.delete(turnId);
  if (state.activeTurnId === turnId) state.activeTurnId = undefined;
  const models = model === undefined ? {} : { models: [model] };
  if (!usage?.observed) {
    return {
      usageStatus: "unavailable",
      usageScope: "main_agent",
      hasSubagents: usage?.hasSubagents ?? false,
      ...models,
    };
  }

  // Codex counts cache reads and writes inside inputTokens.
  return {
    usageStatus: completed ? "complete" : "partial",
    usageScope: "main_agent",
    ...(completed && usage.timing ? { outputTiming: usage.timing } : {}),
    inputTokens: usage.inputTokens,
    cachedInputTokens: Math.min(usage.inputTokens, usage.cachedInputTokens),
    ...(usage.cacheCreationTokens !== undefined
      ? { cacheCreationTokens: Math.min(usage.inputTokens, usage.cacheCreationTokens) }
      : {}),
    outputTokens: usage.outputTokens,
    reasoningTokens: Math.min(usage.outputTokens, usage.reasoningTokens),
    hasSubagents: usage.hasSubagents,
    ...models,
  };
}
