import type { TurnTokenUsage } from "@t3tools/contracts/providerRuntime";

export type OutputTiming = NonNullable<TurnTokenUsage["outputTiming"]>;

// 门槛逐请求判断。含首字等待的短请求偏差更大，采用更高门槛。
export function requestTiming(
  outputTokens: number,
  durationMs: number,
  estimated: boolean,
): OutputTiming | undefined {
  if (
    !Number.isSafeInteger(outputTokens) ||
    !Number.isSafeInteger(durationMs) ||
    outputTokens < (estimated ? 200 : 100) ||
    durationMs < (estimated ? 1000 : 100) ||
    durationMs > 3_600_000 ||
    outputTokens > 10 * durationMs
  )
    return undefined;
  return { outputTokens, durationMs, estimated };
}

export function sumOutputTimings(
  samples: readonly (OutputTiming | undefined)[],
): OutputTiming | undefined {
  let outputTokens = 0;
  let durationMs = 0;
  let estimated = false;
  for (const sample of samples) {
    if (!sample) continue;
    outputTokens += sample.outputTokens;
    durationMs += sample.durationMs;
    estimated ||= sample.estimated;
  }
  return outputTokens > 0 &&
    durationMs > 0 &&
    Number.isSafeInteger(outputTokens) &&
    Number.isSafeInteger(durationMs)
    ? { outputTokens, durationMs, estimated }
    : undefined;
}
