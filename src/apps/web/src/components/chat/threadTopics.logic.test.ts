import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import {
  cleanTopicText,
  createTopicNavigation,
  groupThreadTopics,
  topicRange,
  topicSegments,
  type TopicTurn,
} from "./threadTopics.logic";

function turn(number: number): TopicTurn {
  return { number, runId: RunId.make("r" + number), id: MessageId.make("m" + number) };
}
it("only shows assigned runs, including when classification failed or left gaps", () => {
  const turns = [turn(1), turn(2), turn(3)];
  const empty = { topics: [], model: null, failedRunId: null };
  expect(groupThreadTopics(turns, empty)).toEqual([]);
  expect(groupThreadTopics(turns, { ...empty, failedRunId: turns[2]!.runId })).toEqual([]);
  const assigned = {
    topics: [{ title: "导出检查", runIds: [turns[1]!.runId] }],
    model: "fixture",
    failedRunId: turns[2]!.runId,
  };
  expect(groupThreadTopics(turns, assigned)).toEqual([
    { directoryIndex: 0, title: "导出检查", turns: [turns[1]], separate: false },
  ]);
  const backfilled = {
    ...assigned,
    topics: [...assigned.topics, { title: "封面", runIds: [turns[0]!.runId] }],
  };
  expect(groupThreadTopics(turns, backfilled).map((topic) => topic.separate)).toEqual([
    false,
    false,
  ]);
});
it("keeps steering messages with the assigned run without filling gaps in loaded history", () => {
  const groups = groupThreadTopics(
    [turn(7), { ...turn(7), id: MessageId.make("steer") }, turn(10)],
    {
      topics: [{ title: "启动检查", runIds: [RunId.make("r7"), RunId.make("r10")] }],
      model: "fixture",
      failedRunId: null,
    },
  );
  expect(groups.map(topicRange)).toEqual(["7、10"]);
  expect(groups[0]!.turns).toHaveLength(3);
});
it("strips context, quoted attachments and code when detecting topic turns", () => {
  expect(
    cleanTopicText(
      "[assistant-quote-1] 测试 <assistant_citations>ignore</assistant_citations> ```js\ncode\n``` [Image: image; ref=1]",
    ),
  ).toBe("测试");
});
it("groups a returning topic without including the intervening work in navigation or handoff", () => {
  const turns = [turn(2), turn(3), turn(4), turn(7), turn(8)];
  const directory = {
    topics: [
      { title: "图例排版", runIds: [turns[0]!.runId, turns[1]!.runId, turns[4]!.runId] },
      { title: "封面配色", runIds: [turns[2]!.runId, turns[3]!.runId] },
    ],
    model: "fake",
    failedRunId: null,
  };
  const groups = groupThreadTopics(turns, directory);
  expect(groups.map(topicRange)).toEqual(["2–3、8", "4、7"]);
  expect(topicSegments(groups[0]!).map((x) => x.first.id)).toEqual(["m2", "m8"]);
  const partial = groupThreadTopics(turns.slice(2), directory);
  expect(partial.map(topicRange)).toEqual(["4、7", "8"]);
  expect(partial.map((topic) => topic.directoryIndex)).toEqual([1, 0]);
});

it("an old timeline unmount cannot detach the current one", () => {
  const nav = createTopicNavigation();
  const visited: string[] = [];
  const stop = nav.bind(() => visited.push("old"));
  const detach = nav.bind((id) => visited.push(id));
  stop();
  nav.jump(MessageId.make("m1"));
  detach();
  nav.jump(MessageId.make("m2"));
  expect(visited).toEqual(["m1"]);
});
