import { expect, it } from "@effect/vitest";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { applyClassification, emptyDirectory, topicPrompt } from "./threadTopicClassification.ts";

const run = (i: number) => RunId.make("run" + i);
const inputs = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
  id: run(i),
  turn: i,
  user: "question " + i,
  reply: "reply " + i,
}));

it("validates the entire batch and only sends the active context and topic labels", () => {
  const history = applyClassification(
    emptyDirectory,
    inputs.slice(0, 7),
    {
      assignments: [1, 2, 2, 3, 3, 3, 3].map((topic, i) => ({
        turn: i + 1,
        topic,
        title: ["封面", "图例", "", "配色", "", "", ""][i]!,
      })),
    },
    "test",
  )!;
  const prompt = topicPrompt(history, inputs[6], inputs.slice(7), "按设计目标合并");
  expect(prompt).toContain('"current":3');
  expect(prompt).toContain("按设计目标合并");
  expect(prompt).toContain("图例");
  expect(prompt).not.toContain("question 1");
  const update = (topic: number, turn = 8, title = "") =>
    applyClassification(
      history,
      inputs.slice(7),
      { assignments: [{ topic, turn, title }] },
      "test",
    );
  expect(update(2, 8, "图例排版")?.topics[1]).toEqual({
    title: "图例排版",
    runIds: [run(2), run(3), run(8)],
  });
  expect(update(99)).toBeNull();
  expect(update(4)).toBeNull();
  expect(update(3, 7)).toBeNull();
  expect(update(3, 8, "x".repeat(81))).toBeNull();
  expect(history.topics[1]?.title).toBe("图例");
});
