import { describe, expect, it } from "vite-plus/test";
import { NodeId, ProviderThreadId, ProviderTurnId, RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import { currentRunActivity, isLongWait } from "./runActivity";
import {
  estimateRunCostUsd,
  measureDurations,
  measureRun,
  recentOutputStats,
  type RunReport,
  summarizeLoadedReports,
  sumTurnUsage,
} from "./runInsights.logic";

it("attributes measured work and only warns about evidenced waits, never slow tools", () => {
  const time = (ms: number) => DateTime.makeUnsafe(ms);
  const shell = {
    runtime: { status: "running", activeRunId: "active" },
    connectionPhase: "connected",
  } as Parameters<typeof currentRunActivity>[0];
  const waiting = {
    runs: [],
    attempts: [{ id: "a", runId: "active" }],
    providerTurns: [{ id: "turn", runAttemptId: "a", startedAt: time(0), status: "running" }],
    turnItems: [],
  } as unknown as NonNullable<Parameters<typeof currentRunActivity>[1]>;
  const first = currentRunActivity(shell, waiting);
  expect(first.kind).toBe("waiting");
  expect(isLongWait(first, 19_999)).toBe(false);
  expect(isLongWait(first, 20_000)).toBe(true);
  expect(currentRunActivity(shell, null).kind).toBe("running");
  expect(currentRunActivity({ ...shell, hasPendingApprovals: true }, waiting).kind).toBe(
    "confirming",
  );

  const command = {
    type: "command_execution",
    providerTurnId: "turn",
    runId: "active",
    input: "pnpm test --filter private-name",
    status: "running",
    startedAt: time(34_000),
  } as const;
  const testing = currentRunActivity(shell, { ...waiting, turnItems: [command as never] });
  expect(testing).toMatchObject({ kind: "test", since: 34_000, object: null });
  expect(isLongWait(testing, 128_000)).toBe(false);
  const report = measureRun(
    0,
    128_000,
    [
      {
        ...command,
        type: "assistant_message",
        startedAt: time(10_000),
        completedAt: time(34_000),
      } as never,
      { ...command, completedAt: time(128_000) } as never,
    ],
    waiting.providerTurns,
  );
  expect(report.primary).toBe("tool");
  expect(report.longest).toMatchObject({ phase: { kind: "test" }, duration: 94_000 });
  expect(report.totals).toEqual({
    wait: 10_000,
    model: 24_000,
    tool: 94_000,
    other: 0,
    parallel: 0,
  });
});

describe("turn attribution", () => {
  it("weights only sampled output by its own duration and ignores old and local counters", () => {
    const usage = {
      usageScope: "main_agent",
      usageStatus: "complete",
      inputTokens: 2000,
      outputTokens: 1500,
      hasSubagents: false,
    } as const;
    const measured = {
      ...usage,
      outputTiming: { outputTokens: 400, durationMs: 8000, estimated: false },
    };
    const estimated = {
      ...usage,
      outputTiming: { outputTokens: 200, durationMs: 2000, estimated: true },
    };
    expect(sumTurnUsage([{ turnTokenUsage: usage }]).outputTiming).toBeUndefined();
    expect(
      sumTurnUsage(
        [measured, estimated, usage, { ...estimated, localCommand: true }].map(
          (turnTokenUsage) => ({ turnTokenUsage }),
        ),
      ).outputTiming,
    ).toEqual({ outputTokens: 600, durationMs: 10000, estimated: true });

    const active = ProviderThreadId.make("current");
    const retired = ProviderThreadId.make("previous");
    const reports = new Map<RunId, RunReport>();
    const record = (
      end: number,
      sample: NonNullable<RunReport["turns"][number]["turnTokenUsage"]>,
      providerThreadId = active,
    ) => {
      const turns: RunReport["turns"] = [
        {
          id: ProviderTurnId.make(String(end)),
          nodeId: NodeId.make("node"),
          ordinal: end,
          nativeTurnRef: null,
          runAttemptId: null,
          status: "completed",
          startedAt: null,
          completedAt: null,
          turnTokenUsage: sample,
          providerThreadId,
        },
      ];
      reports.set(RunId.make(String(end)), {
        model: "example",
        start: 0,
        effort: null,
        fast: false,
        items: [],
        end,
        turns,
        usage: sumTurnUsage(turns),
      });
    };
    record(6, estimated, retired);
    record(5, usage);
    expect(recentOutputStats(reports, active)).toBeNull();
    record(4, {
      ...measured,
      outputTiming: { ...measured.outputTiming, outputTokens: 300, durationMs: 2000 },
    });
    record(3, estimated);
    record(2, measured);
    expect(recentOutputStats(reports, active)).toMatchObject({
      latest: { rate: 150, end: 4, duration: 4, output: 1500, cache: null },
      count: 2,
      recent: [
        { end: 2, rate: 50 },
        { end: 4, rate: 150 },
      ],
      peak: 150,
      average: 70,
    });
    const prices = { usageModelAliases: {}, usagePriceOverrides: {} };
    expect(summarizeLoadedReports(reports, prices)).toEqual({ cost: null, cache: null });
    record(7, { ...usage, cachedInputTokens: 0, estimatedCostUsd: 0.006 }, retired);
    expect(summarizeLoadedReports(reports, null).cache?.rate).toBe(0);
    record(8, { ...usage, estimatedCostUsd: 0 });
    record(9, { ...usage, estimatedCostUsd: 0.006 });
    record(10, { ...usage, usageStatus: "partial", cachedInputTokens: 500 });
    record(11, { ...usage, inputTokens: 8000, cachedInputTokens: 7001 });
    expect(summarizeLoadedReports(reports, prices)).toEqual({
      cost: { usd: 0.012, priced: 3 },
      cache: { input: 10000, cached: 7001, counted: 2, rate: 0.7001 },
    });
  });

  it("prices each model separately without double counting cache, reasoning or other agents", () => {
    const usage = {
      usageScope: "main_agent",
      usageStatus: "complete",
      inputTokens: 10_000,
      cachedInputTokens: 8000,
      cacheCreationTokens: 1000,
      outputTokens: 500,
      reasoningTokens: 400,
      hasSubagents: true,
      otherUsage: { inputTokens: 5000, outputTokens: 2000 },
    } as const;
    const settings = {
      usageModelAliases: { preview: "custom" },
      usagePriceOverrides: {
        custom: { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 2 },
      },
    };
    const turn = { turnTokenUsage: usage, model: "gpt-6.3-astra" };
    const price = (turns: Parameters<typeof estimateRunCostUsd>[0]) =>
      estimateRunCostUsd(turns, settings);
    expect(price([turn])).toBeCloseTo(0.0412, 8);
    expect(estimateRunCostUsd([turn], settings, true)).toBeCloseTo(0.0824, 8);
    const recorded = { ...turn, turnTokenUsage: { ...usage, estimatedCostUsd: 0.057 } };
    expect(
      estimateRunCostUsd(
        [recorded],
        { ...settings, usageModelAliases: { "gpt-6.3-astra": "custom" } },
        true,
      ),
    ).toBe(0.057);
    expect(price([recorded, turn])).toBeCloseTo(0.0982, 8);
    const hydrogen = {
      ...turn,
      model: "gemini-4-hydrogen-tiered-high",
      nativeTurnRef: {
        driver: ProviderDriverKind.make("antigravity"),
        nativeId: null,
        strength: "weak",
      },
    } as const;
    expect(price([hydrogen])).toBeCloseTo(0.00735, 8);
    expect(price([{ ...hydrogen, model: "gemini-4-hydrogen-experimental-xhigh" }])).toBeNull();
    expect(price([{ ...hydrogen, nativeTurnRef: null }])).toBeNull();
    expect(
      estimateRunCostUsd([hydrogen], {
        ...settings,
        usageModelAliases: { [hydrogen.model]: "custom" },
      }),
    ).toBeCloseTo(0.011, 8);
    expect(
      price([{ turnTokenUsage: { ...usage, estimatedCostUsd: null }, model: turn.model }]),
    ).toBeNull();
    expect(
      price([
        turn,
        { turnTokenUsage: { ...usage, models: ["preview"] } },
        { turnTokenUsage: { ...usage, localCommand: true } },
      ]),
    ).toBeCloseTo(0.0522, 8);
    expect(price([turn, { ...turn, model: "unknown" }])).toBeNull();
    expect(price([{ ...turn, turnTokenUsage: { ...usage, usageStatus: "partial" } }])).toBeNull();
    expect(
      price([{ ...turn, turnTokenUsage: { ...usage, cachedInputTokens: undefined } }]),
    ).toBeNull();
    expect(
      price([{ ...turn, turnTokenUsage: { ...usage, cachedInputTokens: 10_000 } }]),
    ).toBeNull();
    expect(price([{ turnTokenUsage: { ...usage, models: ["preview", "custom"] } }])).toBeNull();
  });

  it("does not bill overlapped or out-of-bounds intervals twice", () => {
    const totals = measureDurations(0, 128_000, [
      { kind: "wait", start: -50, end: 10_000 },
      { kind: "model", start: 10_000, end: 34_000 },
      { kind: "tool", start: 34_000, end: 128_500 },
      { kind: "tool", start: 36_000, end: 110_000 },
    ]);
    expect(totals).toEqual({ wait: 10_000, model: 24_000, tool: 94_000, parallel: 0, other: 0 });
    expect(
      measureDurations(50, 200, [
        { kind: "model", start: 70, end: 110 },
        { kind: "tool", start: 80, end: 150 },
        { kind: "tool", start: 200, end: 199 },
      ]),
    ).toEqual({ wait: 0, model: 10, tool: 40, parallel: 30, other: 70 });
  });

  it("distinguishes missing cache data from no hits and excludes local-command counters", () => {
    const usage = {
      usageScope: "main_agent",
      usageStatus: "complete",
      inputTokens: 1200,
      outputTokens: 100,
      cachedInputTokens: 900,
      hasSubagents: true,
      otherUsage: { inputTokens: 300, outputTokens: 75 },
    } as const;
    const turn = { turnTokenUsage: usage };
    expect(
      sumTurnUsage([turn, { turnTokenUsage: { ...usage, localCommand: true } }]),
    ).toMatchObject({
      input: 1200,
      output: 100,
      cacheRate: 75,
      extra: 375,
      complete: true,
    });
    expect(sumTurnUsage([turn, {}])).toMatchObject({ complete: false, cacheRate: null });
    expect(sumTurnUsage([{ turnTokenUsage: { ...usage, cachedInputTokens: 0 } }]).cacheRate).toBe(
      0,
    );
    expect(
      sumTurnUsage([{ turnTokenUsage: { ...usage, cachedInputTokens: undefined } }]).cacheRate,
    ).toBeNull();
  });
});
