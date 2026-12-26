import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { makeStreamingTimelineFixture } from "../../test-fixtures";
import { advancePrediction, runSignals, type RunSignals } from "./runEstimate.logic";
import { policy, startScores } from "./runEstimate.model";

const query = "什么是缓存？ [Assistant quote](t3-citation://v1/123?comment=)";
const initial: RunSignals = {
  request: { text: query, first: true, attachment: false, heavy: false },
  tool: false,
  blocked: false,
  commentary: false,
  progress: null,
  answer: false,
  streaming: false,
};
const guarded = { ...initial, request: { ...initial.request!, heavy: true } };
const stream = { ...guarded, answer: true, streaming: true };
const update = (at: number) => ({
  ...guarded,
  commentary: true,
  progress: { text: "我先说明原理。", started: at - 450 },
});

it("applies the launch guard only to the four heavy efforts and still accepts later signals", () => {
  const fixture = makeStreamingTimelineFixture();
  const run = {
    id: fixture.runId,
    ordinal: 1,
    userMessageId: MessageId.make("live-user"),
    modelSelection: { instanceId: ProviderInstanceId.make("test"), model: "test" },
  } as OrchestrationV2Run;
  const turnItems = fixture.visibleTurnItems.flatMap(({ item }) =>
    item.type === "user_message" ? [{ ...item, text: query }] : [],
  );
  for (const effort of ["high", "xhigh", "max", "ultra", "persistent"]) {
    const signals = runSignals(
      {
        ...run,
        modelSelection: {
          ...run.modelSelection,
          options: [{ id: "reasoningEffort", value: effort }],
        },
      },
      { attempts: [], turnItems },
      [],
    );
    expect(startScores({ ...signals.request!, ready: 100 }).start).toBeGreaterThan(policy.high);
    const state = advancePrediction({}, signals, 100);
    expect(state.decision).toBe(effort === "high" ? "start" : undefined);
    if (effort !== "high") {
      expect(advancePrediction(state, update(5400), 5400).decision).toBe("progress");
      expect(advancePrediction(state, stream, 9000).decision).toBe("answer");
    }
  }
});

it("uses request-relative cutoffs and never backdates a late arrival", () => {
  expect(advancePrediction({}, initial, 5000).decision).toBe("start");
  expect(advancePrediction({}, initial, 5001).decision).toBeUndefined();
  const ready = advancePrediction({}, guarded, 100);
  expect(advancePrediction(ready, update(15500), 15500).decision).toBe("progress");
  expect(advancePrediction(ready, update(15501), 15501).decision).toBeUndefined();
  expect(advancePrediction(ready, stream, 49999).decision).toBe("answer");
  expect(advancePrediction(ready, stream, 50000).decision).toBe("slow");
  const first = advancePrediction(ready, update(5400), 5400);
  expect(advancePrediction(first, { ...stream, blocked: true }, 5500)).toBe(first);
});

it("settles silence before late events, unless commentary or a tool already started", () => {
  const work = { ...guarded, request: { ...guarded.request, text: "继续" } };
  const ready = advancePrediction({}, work, 100);
  expect(advancePrediction(ready, work, 7999).decision).toBeUndefined();
  expect(advancePrediction(ready, work, 8000).decision).toBe("slow");
  expect(advancePrediction(ready, stream, 8001).decision).toBe("slow");
  const speaking = advancePrediction(ready, { ...work, commentary: true }, 7999);
  expect(advancePrediction(speaking, update(9000), 9000).decision).toBe("progress");
  const tool = advancePrediction(ready, { ...work, tool: true }, 7999);
  expect(advancePrediction(tool, { ...update(9000), tool: true }, 9000).decision).toBeUndefined();
  expect(advancePrediction(tool, { ...stream, tool: true }, 9000).decision).toBe("answer");
  expect(advancePrediction({}, work, 8001).decision).toBeUndefined();
});

it("uses the first completed progress only, even when another would predict fast", () => {
  const unavailable = advancePrediction({}, { ...update(1000), request: null }, 1000);
  expect(advancePrediction(unavailable, update(5400), 5400).decision).toBeUndefined();
  const negative = advancePrediction(
    {},
    {
      ...guarded,
      request: {
        ...guarded.request,
        attachment: true,
        text: "帮我检查整个项目的代码、设计并修复所有问题，然后完成构建验证，再并行安排子代理进行回归测试，提交并推送发布。",
      },
    },
    800,
  );
  expect(negative.decision).toBe("slow");
  expect(advancePrediction(negative, stream, 2000).decision).toBe("slow");
});

it("ignores async, empty, unphased, inherited and settled replies, and prioritizes blockers", () => {
  const { runId, visibleTurnItems } = makeStreamingTimelineFixture("正文");
  const run = { id: runId, requestedAt: DateTime.makeUnsafe(0) } as OrchestrationV2Run;
  const row = visibleTurnItems.at(-1)!;
  if (row.item.type !== "assistant_message") throw new Error("Missing assistant fixture");
  const final = { ...row.item, phase: "final_answer" as const };
  const thread = { turnItems: [], attempts: [] };
  for (const item of [
    row.item,
    { ...final, delivery: "async" as const },
    { ...final, text: " " },
    { ...final, streaming: false },
    { ...final, runId: RunId.make("other") },
    { ...final, phase: "partial_answer" as const },
  ])
    expect(runSignals(run, thread, [{ ...row, item }]).streaming).toBe(false);
  expect(
    runSignals(run, thread, [{ ...row, item: final, visibility: "inherited" }]).streaming,
  ).toBe(false);
  for (const type of [
    "file_change",
    "approval_request",
    "user_input_request",
    "secret_request",
    "subagent",
    "run_interrupt_request",
    "error",
    "user_message",
  ]) {
    const signals = runSignals(
      run,
      { ...thread, turnItems: [{ type, runId } as OrchestrationV2TurnItem] },
      [{ ...row, item: final }],
    );
    expect(signals.streaming).toBe(true);
    expect(advancePrediction({}, signals, 700).decision).toBe("slow");
  }
  const retries = [{ runId, reason: "retry" }] as const;
  expect(runSignals(run, { ...thread, attempts: retries }, []).blocked).toBe(true);
});
