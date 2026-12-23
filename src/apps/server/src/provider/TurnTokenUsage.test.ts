import { describe, expect, it } from "vite-plus/test";
import { estimateTurnCost } from "../usage/TurnPricing.ts";
import {
  claudeLedgerDelta,
  claudeModelLedger,
  normalizeClaudeTurnTokenUsage,
} from "./ClaudeTurnTokenUsage.ts";
import {
  accumulateCodexTurnTokenUsage,
  completeCodexTurnTokenUsage,
  getCodexTurnAccumulator,
  makeCodexTurnTokenUsageState,
  observeCodexTiming,
} from "./CodexTurnTokenUsage.ts";

const breakdown = (input: number, cached: number, output: number) => ({
  totalTokens: input + output,
  inputTokens: input,
  cachedInputTokens: cached,
  outputTokens: output,
  reasoningOutputTokens: 0,
});
const update = (total: ReturnType<typeof breakdown>, last = total) => ({
  total,
  last,
  modelContextWindow: 200_000,
});

describe("billable native turn usage", () => {
  it("matches each Codex response once and leaves parallel tool time out of both requests", () => {
    const state = makeCodexTurnTokenUsageState();
    state.activeTurnId = "live";
    getCodexTurnAccumulator(state, "live");
    const event = (type: string, phase: "start" | "end", ms: number) =>
      observeCodexTiming(state, "live", type, phase, ms);
    event("userMessage", "end", 1000);
    event("reasoning", "end", 1800);
    event("commandExecution", "start", 3000);
    event("webSearch", "start", 3100);
    event("webSearch", "end", 6000);
    event("commandExecution", "end", 23000);
    const first = update(breakdown(600, 0, 200));
    accumulateCodexTurnTokenUsage(state, "live", first);
    accumulateCodexTurnTokenUsage(state, "live", first);
    observeCodexTiming(state, "other", "userMessage", "end", 29000);
    event("agentMessage", "end", 31000);
    accumulateCodexTurnTokenUsage(
      state,
      "live",
      update(breakdown(900, 0, 600), breakdown(300, 0, 400)),
    );
    expect(completeCodexTurnTokenUsage(state, "live", true)?.outputTiming).toEqual({
      outputTokens: 600,
      durationMs: 10000,
      estimated: true,
    });
  });

  it("skips short, merged, interrupted and unanchored Codex samples", () => {
    for (const [tokens, ms, extra, complete] of [
      [199, 2000, 0, true],
      [201, 999, 0, true],
      [202, 2000, 10, true],
      [300, 2000, 0, false],
      [300, 0, 0, true],
    ] as const) {
      const state = makeCodexTurnTokenUsageState();
      state.activeTurnId = "live";
      getCodexTurnAccumulator(state, "live");
      observeCodexTiming(state, "live", "userMessage", "end", 1000);
      if (ms) observeCodexTiming(state, "live", "agentMessage", "end", 1000 + ms);
      accumulateCodexTurnTokenUsage(
        state,
        "live",
        update(breakdown(300, 0, tokens + extra), breakdown(300, 0, tokens)),
      );
      expect(completeCodexTurnTokenUsage(state, "live", complete).outputTiming).toBeUndefined();
    }
  });

  it("adds each Codex response once and excludes the prior resumed history", () => {
    const state = makeCodexTurnTokenUsageState();
    state.activeTurnId = "turn";
    const first = update(breakdown(1010, 505, 102), breakdown(10, 5, 2));
    accumulateCodexTurnTokenUsage(state, "turn", first);
    accumulateCodexTurnTokenUsage(state, "turn", first);
    accumulateCodexTurnTokenUsage(
      state,
      "turn",
      update(breakdown(1030, 515, 108), breakdown(20, 10, 6)),
    );
    expect(completeCodexTurnTokenUsage(state, "turn", true)).toEqual({
      usageStatus: "complete",
      usageScope: "main_agent",
      hasSubagents: false,
      inputTokens: 30,
      cachedInputTokens: 15,
      outputTokens: 8,
      reasoningTokens: 0,
    });
  });

  it("prices fast and long Codex requests independently across the threshold and duplicate snapshots", () => {
    const state = makeCodexTurnTokenUsageState();
    state.activeTurnId = "turn";
    const first = breakdown(272000, 200000, 1000);
    accumulateCodexTurnTokenUsage(state, "turn", update(first), { speed: "standard" });
    const second = update(breakdown(552000, 450000, 2000), breakdown(280000, 250000, 1000));
    accumulateCodexTurnTokenUsage(state, "turn", second, { speed: "fast" });
    accumulateCodexTurnTokenUsage(state, "turn", second, { speed: "fast" });
    const requests = getCodexTurnAccumulator(state, "turn").requests;
    const usage = completeCodexTurnTokenUsage(state, "turn", true, "gpt-6.3-astra");
    const settings = { usagePriceOverrides: {}, usageModelAliases: {} };
    expect(requests).toHaveLength(2);
    expect(estimateTurnCost(usage, requests, "standard", new Map(), settings)).toBeCloseTo(
      (72000 * 8 + 200000 * 0.4 + 1000 * 40 + 30000 * 32 + 250000 * 1.6 + 1000 * 120) / 1e6,
      10,
    );
    expect(estimateTurnCost(usage, requests.slice(1), "standard", new Map(), settings)).toBeNull();
    expect(
      estimateTurnCost(usage, requests, "standard", new Map(), {
        ...settings,
        usagePriceOverrides: {
          "gpt-6.3-astra": { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 2 },
        },
      }),
    ).toBeCloseTo(0.556, 10);
  });

  it("does not count a response twice after a late Codex snapshot from the previous turn", () => {
    const state = makeCodexTurnTokenUsageState();
    const previous = update(breakdown(100, 40, 20));
    state.activeTurnId = "current";
    // A restored report can still provide the first baseline, before this turn reports usage.
    accumulateCodexTurnTokenUsage(state, "previous", previous);
    accumulateCodexTurnTokenUsage(
      state,
      "current",
      update(breakdown(140, 60, 25), breakdown(30, 15, 4)),
    );
    accumulateCodexTurnTokenUsage(state, "previous", previous);
    accumulateCodexTurnTokenUsage(
      state,
      "current",
      update(breakdown(170, 75, 29), breakdown(30, 15, 4)),
    );
    expect(completeCodexTurnTokenUsage(state, "current", true)).toMatchObject({
      usageStatus: "complete",
      inputTokens: 70,
      cachedInputTokens: 35,
      outputTokens: 9,
    });
  });

  it("keeps previous responses when compaction resets Codex cumulative counters", () => {
    const state = makeCodexTurnTokenUsageState();
    state.activeTurnId = "turn";
    accumulateCodexTurnTokenUsage(state, "turn", update(breakdown(100, 40, 20)));
    accumulateCodexTurnTokenUsage(state, "turn", update(breakdown(20, 5, 3)));
    getCodexTurnAccumulator(state, "turn").hasSubagents = true;
    expect(completeCodexTurnTokenUsage(state, "turn", false)).toMatchObject({
      usageStatus: "partial",
      hasSubagents: true,
      inputTokens: 120,
      cachedInputTokens: 45,
      outputTokens: 23,
    });
  });

  it("counts Claude cached input inside total input and bounds thinking output", () => {
    expect(
      normalizeClaudeTurnTokenUsage(
        {
          subtype: "success",
          usage: {
            input_tokens: 100,
            cache_read_input_tokens: 40,
            cache_creation_input_tokens: 10,
            output_tokens: 20,
            output_tokens_details: { thinking_tokens: 25 },
          },
        },
        true,
        "completed",
      ),
    ).toEqual({
      usageStatus: "complete",
      usageScope: "main_agent",
      hasSubagents: true,
      inputTokens: 150,
      cachedInputTokens: 40,
      cacheCreationTokens: 10,
      outputTokens: 20,
      reasoningTokens: 20,
    });
  });

  it.each(["failed", "interrupted", "completed"] as const)(
    "retains measured Claude steering usage as partial after %s without final usage",
    (status) => {
      expect(
        normalizeClaudeTurnTokenUsage(
          status === "completed" ? { subtype: "success" } : undefined,
          true,
          status,
          [
            { input_tokens: 100, cache_read_input_tokens: 40, output_tokens: 20 },
            { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 3 },
          ],
        ),
      ).toEqual({
        usageStatus: "partial",
        usageScope: "main_agent",
        hasSubagents: true,
        inputTokens: 147,
        cachedInputTokens: 42,
        outputTokens: 23,
      });
    },
  );

  it.each([undefined])(
    "keeps unavailable Claude usage unavailable without measured segments (%s)",
    (usage) => {
      expect(
        normalizeClaudeTurnTokenUsage({ subtype: "success", usage }, false, "completed")
          .usageStatus,
      ).toBe("unavailable");
    },
  );

  it("measures Claude ledger growth only from a known, nondecreasing baseline", () => {
    const ledger = (output: number) =>
      claudeModelLedger({ "claude-sonnet-4-6": { inputTokens: 100, outputTokens: output } });
    expect(claudeLedgerDelta(ledger(10), ledger(25))).toEqual({ inputTokens: 0, outputTokens: 15 });
    expect(claudeLedgerDelta(ledger(25), ledger(10))).toBeUndefined();
    expect(claudeLedgerDelta(undefined, ledger(10))).toBeUndefined();
    expect(claudeModelLedger({})).toBeUndefined();
  });

  it("adds Claude steering segments to the final measured result once", () => {
    expect(
      normalizeClaudeTurnTokenUsage(
        { subtype: "success", usage: { input_tokens: 5, output_tokens: 3 } },
        false,
        "completed",
        [{ input_tokens: 4, output_tokens: 2 }],
      ),
    ).toMatchObject({ usageStatus: "complete", inputTokens: 9, outputTokens: 5 });
  });
});
