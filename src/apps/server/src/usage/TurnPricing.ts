import type { ServerSettings } from "@t3tools/contracts/settings";
import type { TurnTokenUsage } from "@t3tools/contracts/providerRuntime";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import type { UsageSpeed } from "@t3tools/provider-core/server/usage";
import { basePrices, fallbackFastMultiplier } from "@t3tools/shared/turnPrices";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import { resolveModelAliases } from "./usageAggregation.ts";
import {
  createOverrideRateTable,
  lookupRate,
  parseRateTable,
  priceUsageWithCacheSavings,
  recordRate,
  type RateTable,
} from "./usagePricing.ts";

// 只在本次执行期间保留逐请求计数。持久化的只有主代理本轮美元估价。
export interface RequestUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheCreationTokens?: number | undefined;
  readonly cacheCreation1hTokens?: number | undefined;
  readonly model?: string | undefined;
  readonly speed?: UsageSpeed | undefined;
}

export class TurnPricing extends Context.Service<
  TurnPricing,
  {
    readonly warm: Effect.Effect<void>;
    readonly capture: (
      usage: TurnTokenUsage,
      requests: readonly RequestUsage[],
      speed: UsageSpeed,
      provider?: UsageProviderKind,
    ) => Effect.Effect<TurnTokenUsage>;
  }
>()("t3/usage/TurnPricing") {}

const offlineRates = parseRateTable(
  Object.fromEntries(
    [...basePrices].map(([model, price]) => {
      const input = price.inputCostPerMillionTokens / 1e6;
      const output = price.outputCostPerMillionTokens / 1e6;
      const write = (price.cacheWriteCostPerMillionTokens ?? price.inputCostPerMillionTokens) / 1e6;
      return [
        model,
        {
          input_cost_per_token: input,
          output_cost_per_token: output,
          cache_read_input_token_cost:
            (price.cacheReadCostPerMillionTokens ?? price.inputCostPerMillionTokens) / 1e6,
          cache_creation_input_token_cost: write,
          ...(model.startsWith("claude-")
            ? { cache_creation_input_token_cost_above_1hr: input * 2 }
            : {}),
          provider_specific_entry: { fast: fallbackFastMultiplier(model) },
          ...(model.startsWith("gpt-6")
            ? {
                input_cost_per_token_above_272k_tokens: input * 2,
                output_cost_per_token_above_272k_tokens: output * 1.5,
              }
            : {}),
          ...(model === "claude-haiku-5-5"
            ? {
                input_cost_per_token_above_100k_tokens: input * 5,
                output_cost_per_token_above_100k_tokens: output * 5,
              }
            : {}),
        },
      ];
    }),
  ),
);

export function estimateTurnCost(
  usage: TurnTokenUsage,
  requests: readonly RequestUsage[],
  speed: UsageSpeed,
  rates: RateTable,
  settings: Pick<ServerSettings, "usageModelAliases" | "usagePriceOverrides">,
  resolveRateModel?: (model: string) => string | undefined,
): number | null {
  if (
    usage.usageStatus !== "complete" ||
    usage.localCommand ||
    usage.cachedInputTokens === undefined
  )
    return null;
  const aliases = resolveModelAliases(settings.usageModelAliases);
  const overrides = createOverrideRateTable(settings.usagePriceOverrides);
  const soleModel = usage.models?.length === 1 ? usage.models[0] : undefined;
  let input = 0,
    output = 0,
    read = 0,
    written = 0;
  for (const request of requests) {
    input += request.inputTokens;
    output += request.outputTokens;
    read += request.cachedInputTokens;
    written += request.cacheCreationTokens ?? 0;
  }
  const matched =
    requests.length > 0 &&
    input === usage.inputTokens &&
    output === usage.outputTokens &&
    read === usage.cachedInputTokens &&
    written === (usage.cacheCreationTokens ?? 0);
  if (
    !matched &&
    requests.some(
      (request) =>
        (request.speed !== undefined && request.speed !== speed) ||
        (request.model !== undefined && request.model !== soleModel),
    )
  )
    return null;
  // 漏报或合并的请求不能用整轮输入触发长上下文档位。
  const calls: readonly RequestUsage[] = matched
    ? requests
    : [{ ...usage, cachedInputTokens: usage.cachedInputTokens }];
  let cost = 0;
  for (const request of calls) {
    const raw = request.model ?? soleModel;
    if (!raw) return null;
    const alias = aliases.get(raw);
    const model = alias ?? raw;
    const rateModel = alias && lookupRate(rates, model) ? undefined : resolveRateModel?.(model);
    const pricingModel = rateModel === undefined ? { model } : { model, rateModel };
    const table = recordRate(rates, pricingModel) ? rates : offlineRates;
    const rate = overrides.get(model) ?? recordRate(table, pricingModel);
    if (
      !rate ||
      (!matched && rate.contextTiers.some((t) => request.inputTokens > t.thresholdTokens))
    )
      return null;
    const cacheCreationTokens = request.cacheCreationTokens ?? 0;
    const uncachedInputTokens =
      request.inputTokens - request.cachedInputTokens - cacheCreationTokens;
    if (uncachedInputTokens < 0) return null;
    const priced = priceUsageWithCacheSavings(
      table,
      {
        ...pricingModel,
        speed: request.speed ?? speed,
        reportedCostUsd: null,
        cacheCreation1hTokens: request.cacheCreation1hTokens ?? 0,
        totals: {
          uncachedInputTokens,
          cachedInputTokens: request.cachedInputTokens,
          cacheCreationTokens,
          outputTokens: request.outputTokens,
          reasoningTokens: 0,
        },
      },
      overrides,
    );
    if (priced.costSource === "unpriced" || priced.costUsd < 0) return null;
    cost += priced.costUsd;
  }
  return Number.isFinite(cost) ? cost : null;
}
