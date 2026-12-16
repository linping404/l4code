import { ProviderInstanceId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { estimateFromSimilar, estimateVisible } from "./runEstimate.logic";

const model = {
  instanceId: ProviderInstanceId.make("local"),
  model: "test-medium",
  options: [{ id: "reasoningEffort", value: "high" }],
};
const question = { model, text: "这个分支和 worktree 有什么区别？" };
const time = (seconds: number) => ({ ...question, ms: seconds * 1000 });
const four = [8, 10, 18, 25].map(time);

it("waits for four comparable successful samples and expires the hint", () => {
  expect(estimateFromSimilar(question, four.slice(1))).toBeNull();
  expect(estimateFromSimilar(question, [...four, time(60)])).toBeNull();
  const result = estimateFromSimilar(question, four);
  expect(result).toEqual({ low: 0, high: 30, samples: 4 });
  expect(estimateVisible(result!, 29_999)).toBe(true);
  expect(estimateVisible(result!, 30_000)).toBe(false);
});

it("does not mix model, effort, instance, task or very different lengths", () => {
  for (const unsuitable of [
    { ...time(5), model: { ...model, instanceId: ProviderInstanceId.make("other") } },
    { ...time(5), model: { ...model, model: "another-model" } },
    { ...time(5), model: { ...model, options: [{ id: "reasoningEffort", value: "low" }] } },
    { ...time(5), text: "运行所有集成测试" },
    { ...time(5), text: question.text.repeat(20) },
    time(0),
  ])
    expect(estimateFromSimilar(question, [unsuitable, ...four.slice(1)])).toBeNull();
  expect(estimateFromSimilar({ ...question, text: "继续" }, four)).toBeNull();
});

it("rounds a stable longer interval outwards and withholds scattered durations", () => {
  expect(estimateFromSimilar(question, [40, 50, 50, 65].map(time))).toEqual({
    low: 30,
    high: 75,
    samples: 4,
  });
  expect(estimateFromSimilar(question, [100, 200, 800, 150].map(time))).toBeNull();
  expect(estimateFromSimilar(question, [128, 145, 138, 170].map(time))).toEqual({
    low: 120,
    high: 180,
    samples: 4,
  });
});
