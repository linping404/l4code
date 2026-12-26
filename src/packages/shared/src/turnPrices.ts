import type { UsageModelPriceOverride } from "@t3tools/contracts/settings";

// 2026-12-15 按 T3 用量页读取的 LiteLLM 价格表核对。仅供离线和旧记录使用。
function basePrice(
  input: number,
  output: number,
  read: number,
  write: number,
): UsageModelPriceOverride {
  return {
    inputCostPerMillionTokens: input,
    outputCostPerMillionTokens: output,
    cacheReadCostPerMillionTokens: read,
    cacheWriteCostPerMillionTokens: write,
  };
}

export const basePrices = new Map([
  ["gpt-6.3-astra", basePrice(8, 40, 0.4, 10)],
  ["gpt-6.2-astra", basePrice(8, 40, 0.4, 10)],
  ["gpt-6.2-sol", basePrice(2, 10, 0.1, 2.5)],
  ["gpt-6.1-sol", basePrice(2, 10, 0.1, 2.5)],
  ["gpt-6.1-terra", basePrice(1, 5, 0.05, 1.25)],
  ["gpt-6-astra", basePrice(10, 50, 1, 12.5)],
  ["gpt-6-sol", basePrice(2, 10, 0.2, 2.5)],
  ["gpt-6-luna", basePrice(0.1, 0.5, 0.01, 0.125)],
  ["claude-fable-5-2", basePrice(8, 40, 0.2, 10)],
  ["claude-opus-5-5", basePrice(4, 20, 0.2, 5)],
  ["claude-sonnet-5-5", basePrice(2, 10, 0.1, 2.5)],
  ["claude-haiku-5-5", basePrice(0.1, 0.5, 0.01, 0.125)],
  ["gemini-4-hydrogen", basePrice(1.5, 7.5, 0.075, 1.5)],
  ["gemini-4-neon", basePrice(3, 15, 0.15, 3)],
  ["gemini-4-argon", basePrice(4, 20, 0.2, 4)],
  ["gemini-4-carbon", basePrice(4, 20, 0.2, 4)],
]);

export function fallbackFastMultiplier(model: string) {
  return basePrices.has(model) &&
    (model.startsWith("gpt-6") || model === "claude-fable-5-2" || model === "claude-opus-5-5")
    ? 2
    : 1;
}
