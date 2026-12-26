import { sumOutputTimings, type OutputTiming } from "@t3tools/shared/outputTiming";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts/orchestrationV2";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ServerSettings } from "@t3tools/contracts/settings";
import type { ThreadStructure, ThreadStructureTurnItem } from "@t3tools/client-runtime/state/shell";
import { antigravityRateModel } from "@t3tools/shared/antigravityRateModel";
import { basePrices, fallbackFastMultiplier } from "@t3tools/shared/turnPrices";
import { formatUsd } from "@t3tools/shared/usageFormat";
import { activityForItem, isToolActivity } from "./runActivity";

export type TimeBucket = "model" | "tool" | "wait" | "parallel" | "other";
interface TimedActivity {
  readonly start: number;
  readonly end: number;
  readonly kind: "model" | "tool" | "wait";
}
export const TIME_BUCKETS = ["model", "tool", "wait", "parallel", "other"] as const;

// 以时间边界为单位累计，同类并发取并集，跨类别重叠单列。
export function measureDurations(start: number, end: number, activities: readonly TimedActivity[]) {
  const totals: Record<TimeBucket, number> = { model: 0, tool: 0, wait: 0, parallel: 0, other: 0 };
  const active = { model: 0, tool: 0, wait: 0 };
  const changes = activities
    .flatMap((activity) => {
      const left = Math.max(start, activity.start);
      const right = Math.min(end, activity.end);
      return right > left
        ? [
            { time: left, kind: activity.kind, delta: 1 },
            { time: right, kind: activity.kind, delta: -1 },
          ]
        : [];
    })
    .sort((a, b) => a.time - b.time);
  let cursor = start;
  for (const { time, kind, delta } of changes) {
    const count = Number(active.model > 0) + Number(active.tool > 0) + Number(active.wait > 0);
    const bucket: TimeBucket =
      count > 1
        ? "parallel"
        : active.model
          ? "model"
          : active.tool
            ? "tool"
            : active.wait
              ? "wait"
              : "other";
    totals[bucket] += time - cursor;
    active[kind] += delta;
    cursor = time;
  }
  totals.other += Math.max(0, end - cursor);
  return totals;
}

export function measureRun(
  start: number,
  end: number,
  items: readonly ThreadStructureTurnItem[],
  turns: readonly OrchestrationV2ProviderTurn[],
) {
  const intervals: TimedActivity[] = [];
  let longest: { phase: NonNullable<ReturnType<typeof activityForItem>>; duration: number } | null =
    null;
  const firstEvents = new Map<string, number>();
  for (const item of items) {
    if (!item.startedAt || item.type === "user_message") continue;
    const phase = activityForItem(item);
    if (!phase) continue;
    const from = item.startedAt.epochMilliseconds;
    if (item.providerTurnId) {
      const previous = firstEvents.get(item.providerTurnId);
      if (previous === undefined || from < previous) firstEvents.set(item.providerTurnId, from);
    }
    if (!item.completedAt) continue;
    const to = item.completedAt.epochMilliseconds;
    const duration = Math.min(end, to) - Math.max(start, from);
    if (duration <= 0) continue;
    if (isToolActivity(item)) {
      intervals.push({ start: from, end: to, kind: "tool" });
    } else if (item.type === "reasoning" || item.type === "assistant_message") {
      intervals.push({ start: from, end: to, kind: "model" });
    } else if (
      item.type === "approval_request" ||
      item.type === "user_input_request" ||
      item.type === "secret_request"
    ) {
      intervals.push({ start: from, end: to, kind: "wait" });
    } else continue;
    if (!longest || duration > longest.duration) longest = { phase, duration };
  }
  for (const turn of turns) {
    const first = firstEvents.get(turn.id);
    const from = turn.startedAt?.epochMilliseconds;
    if (
      first !== undefined &&
      from !== undefined &&
      first > from &&
      (!turn.completedAt || first <= turn.completedAt.epochMilliseconds)
    ) {
      intervals.push({ start: from, end: first, kind: "wait" });
    }
  }
  const totals = measureDurations(start, end, intervals);
  const primary = TIME_BUCKETS.reduce(
    (winner, key) => (totals[key] > totals[winner] ? key : winner),
    TIME_BUCKETS[0] as TimeBucket,
  );
  return { totals, primary, longest };
}

export function effortOf(model: ModelSelection) {
  const effort = model.options?.find(
    ({ id }) =>
      id === "reasoningEffort" ||
      id === "effort" ||
      id === "thinkingLevel" ||
      id === "reasoning_effort",
  )?.value;
  return typeof effort === "string" ? effort : null;
}

type UsageTurn = Pick<OrchestrationV2ProviderTurn, "turnTokenUsage" | "model"> &
  Partial<Pick<OrchestrationV2ProviderTurn, "nativeTurnRef">>;

type PriceSettings = Pick<ServerSettings, "usageModelAliases" | "usagePriceOverrides">;

export function estimateRunCostUsd(
  turns: readonly UsageTurn[],
  { usageModelAliases: aliases, usagePriceOverrides: prices }: PriceSettings,
  fast = false,
) {
  let total: number | null = null;
  for (const turn of turns) {
    const usage = turn.turnTokenUsage;
    if (usage?.localCommand) continue;
    if (usage?.usageStatus !== "complete") return null;
    if (usage.estimatedCostUsd !== undefined) {
      if (usage.estimatedCostUsd === null) return null;
      total = (total ?? 0) + usage.estimatedCostUsd;
      continue;
    }
    // 旧服务端仅记录整轮合计。可以按原请求的速度折算，无法据此判定长上下文。
    if (usage.cachedInputTokens === undefined) return null;
    const model = turn.model ?? usage.models?.[0];
    if (!model || usage.models?.some((id) => id !== model)) return null;
    let target = model;
    if (Object.hasOwn(aliases, model)) {
      const seen = new Set<string>();
      while (Object.hasOwn(aliases, target)) {
        if (seen.has(target)) return null;
        seen.add(target);
        target = aliases[target]!;
      }
    }
    const rateModel =
      turn.nativeTurnRef?.driver === "antigravity" ? antigravityRateModel(target) : target;
    const price = Object.hasOwn(prices, target) ? prices[target] : basePrices.get(rateModel);
    if (!price) return null;
    const read = usage.cachedInputTokens;
    const written = usage.cacheCreationTokens ?? 0;
    const uncached = usage.inputTokens - read - written;
    if (uncached < 0) return null;
    const inputRate = price.inputCostPerMillionTokens;
    const cost =
      uncached * inputRate +
      read * (price.cacheReadCostPerMillionTokens ?? inputRate) +
      written * (price.cacheWriteCostPerMillionTokens ?? inputRate) +
      usage.outputTokens * price.outputCostPerMillionTokens;
    const multiplier =
      fast && !Object.hasOwn(prices, target) ? fallbackFastMultiplier(rateModel) : 1;
    total = (total ?? 0) + (cost * multiplier) / 1_000_000;
  }
  return total !== null && Number.isFinite(total) ? total : null;
}

export function formatEstimatedCost(cost: number) {
  return cost > 0 && cost < 0.01 ? "<$0.01" : `≈${formatUsd(cost)}`;
}

// 费用和缓存分别统计。按原始输入量加权，不能平均每轮已取整的命中率。
export function summarizeLoadedReports(
  reports: ReadonlyMap<RunId, RunReport>,
  settings: PriceSettings | null | undefined,
) {
  let usd = 0;
  let priced = 0;
  const cache = { input: 0, cached: 0, counted: 0 };
  for (const { usage, turns, fast } of reports.values()) {
    if (!usage.complete) continue;
    if (usage.cacheRate !== null && usage.input !== null && usage.cached !== null) {
      cache.input += usage.input;
      cache.cached += usage.cached;
      cache.counted++;
    }
    if (!settings) continue;
    const cost = estimateRunCostUsd(turns, settings, fast);
    if (cost === null) continue;
    usd += cost;
    priced++;
  }
  return {
    cost: priced > 0 ? { usd, priced } : null,
    cache: cache.input > 0 ? { ...cache, rate: cache.cached / cache.input } : null,
  };
}

// tokenUsage 是上下文窗口快照。只对提供商明确给出的本轮账目求和。
export function sumTurnUsage(turns: readonly UsageTurn[]) {
  const entries = turns.filter((turn) => !turn.turnTokenUsage?.localCommand);
  const usages = entries.map((turn) => turn.turnTokenUsage);
  const sum = (
    key:
      | "inputTokens"
      | "outputTokens"
      | "cachedInputTokens"
      | "cacheCreationTokens"
      | "reasoningTokens",
  ) => {
    const counts = usages.flatMap((usage) => usage?.[key] ?? []);
    return counts.length > 0 ? counts.reduce((a, b) => a + b, 0) : null;
  };
  const input = sum("inputTokens");
  const output = sum("outputTokens");
  const cached = sum("cachedInputTokens");
  const complete = entries.length > 0 && usages.every((usage) => usage?.usageStatus === "complete");
  const hasCache = complete && usages.every((usage) => usage?.cachedInputTokens !== undefined);
  const extra = usages.flatMap((usage) => usage?.otherUsage ?? []);
  return {
    models: [
      ...new Set(
        entries.flatMap((turn) =>
          turn.model ? [turn.model] : (turn.turnTokenUsage?.models ?? []),
        ),
      ),
    ],
    input,
    output,
    cached,
    outputTiming: sumOutputTimings(usages.map((usage) => usage?.outputTiming)),
    cacheRate:
      hasCache && input !== null && input > 0 && cached !== null && cached <= input
        ? Math.round((cached / input) * 100)
        : null,
    written: sum("cacheCreationTokens"),
    reasoning: sum("reasoningTokens"),
    extra: extra.length
      ? extra.reduce((total, item) => total + item.inputTokens + item.outputTokens, 0)
      : null,
    complete,
  };
}

export function outputRate(timing: OutputTiming) {
  return (timing.outputTokens * 1000) / timing.durationMs;
}

// 仅比较当前提供方会话中同模型、同计时方式的最近 14 轮。未计时的轮次不补零。
export function recentOutputStats(
  reports: ReadonlyMap<RunId, RunReport>,
  activeId: ThreadStructure["thread"]["activeProviderThreadId"],
) {
  const samples = Array.from(reports)
    .filter(
      ([, report]) =>
        report.turns.some((turn) => !turn.turnTokenUsage?.localCommand) &&
        report.turns.every((turn) => !activeId || turn.providerThreadId === activeId),
    )
    .sort(([, a], [, b]) => a.end - b.end);
  const last = samples.at(-1)?.[1];
  if (!last) return null;
  const { model } = last;
  const providerId = activeId ?? last.turns[0]?.providerThreadId;
  const measured = samples.flatMap(([id, { usage, model: name, turns, start, end, effort }]) =>
    model === name &&
    usage.outputTiming &&
    turns.every((turn) => turn.providerThreadId === providerId)
      ? [
          {
            id,
            end,
            effort,
            duration: end - start,
            output: usage.complete ? usage.output : null,
            timing: usage.outputTiming,
            rate: outputRate(usage.outputTiming),
            cache: usage.cacheRate,
          },
        ]
      : [],
  );
  const latest = measured.at(-1);
  if (!latest) return null;
  const comparable = measured.filter((item) => item.timing.estimated === latest.timing.estimated);
  const recent = comparable.slice(-14);
  const total = sumOutputTimings(recent.map((item) => item.timing));
  if (!total) return null;
  return {
    model,
    latest,
    recent,
    count: comparable.length,
    average: outputRate(total),
    peak: Math.max(...recent.map((item) => item.rate)),
  };
}

function indexReports(
  thread: Pick<ThreadStructure, "attempts" | "providerTurns" | "runs" | "turnItems">,
) {
  const attempts = new Map(thread.attempts.map((attempt) => [attempt.id, attempt.runId]));
  const byTurn = new Map(
    thread.attempts.flatMap((attempt) =>
      attempt.providerTurnId === null ? [] : [[attempt.providerTurnId, attempt.runId] as const],
    ),
  );
  const turnsByRun = new Map<RunId, OrchestrationV2ProviderTurn[]>();
  const itemsByRun = new Map<RunId, ThreadStructureTurnItem[]>();
  for (const item of thread.turnItems) {
    if (!item.runId) continue;
    if (item.providerTurnId && item.type !== "subagent" && !item.parentItemId)
      byTurn.set(item.providerTurnId, item.runId);
    const current = itemsByRun.get(item.runId);
    if (current) current.push(item);
    else itemsByRun.set(item.runId, [item]);
  }
  for (const turn of thread.providerTurns) {
    if (turn.promptDropped) continue;
    const runId =
      (turn.runAttemptId ? attempts.get(turn.runAttemptId) : undefined) ?? byTurn.get(turn.id);
    if (!runId) continue;
    const current = turnsByRun.get(runId);
    if (current) current.push(turn);
    else turnsByRun.set(runId, [turn]);
  }
  const reports = new Map<RunId, RunReport>();
  const total = { input: 0, output: 0, counted: 0, runs: 0 };
  for (const run of thread.runs) {
    if (!run.completedAt || run.status !== "completed") continue;
    const start = run.requestedAt.epochMilliseconds;
    const end = run.completedAt.epochMilliseconds;
    if (end < start) continue;
    const turns = turnsByRun.get(run.id) ?? [];
    const usage = sumTurnUsage(turns);
    total.runs++;
    if (usage.complete && usage.input !== null && usage.output !== null) {
      total.counted++;
      total.input += usage.input;
      total.output += usage.output;
    }
    reports.set(run.id, {
      start,
      end,
      turns,
      usage,
      model: usage.models.join(" / ") || run.modelSelection.model,
      effort: effortOf(run.modelSelection),
      fast:
        run.modelSelection.options?.some(
          ({ id, value }) =>
            (id === "serviceTier" && (value === "fast" || value === "priority")) ||
            (id === "fastMode" && value === true),
        ) ?? false,
      items: itemsByRun.get(run.id) ?? [],
    });
  }
  return { reports, total };
}

export interface RunReport {
  readonly start: number;
  readonly end: number;
  readonly turns: readonly OrchestrationV2ProviderTurn[];
  readonly usage: ReturnType<typeof sumTurnUsage>;
  readonly model: string;
  readonly effort: string | null;
  readonly fast: boolean;
  readonly items: readonly ThreadStructureTurnItem[];
}

// 同一份不可变投影只建一次索引，虚拟列表滚动时不反复遍历长会话。
const reportsByProjection = new WeakMap<ThreadStructure, ReturnType<typeof indexReports>>();
export function getRunReports(projection: ThreadStructure) {
  const known = reportsByProjection.get(projection);
  if (known) return known;
  const indexed = indexReports(projection);
  reportsByProjection.set(projection, indexed);
  return indexed;
}
