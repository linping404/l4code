import { cleanTopicText } from "@t3tools/shared/threadTopics";
import type { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ThreadTopicDirectory } from "@t3tools/contracts/orchestrationV2";
import type {
  ThreadStructure,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";

export interface TopicTurn {
  readonly id: MessageId;
  readonly runId: RunId;
  readonly number: number;
}
export interface ThreadTopic {
  readonly directoryIndex: number;
  readonly title: string;
  readonly turns: readonly TopicTurn[];
  readonly separate: boolean;
}

export { cleanTopicText } from "@t3tools/shared/threadTopics";

export function groupThreadTopics(
  turns: readonly TopicTurn[],
  directory: ThreadTopicDirectory,
): readonly ThreadTopic[] {
  const assignments = new Map(
    directory.topics.flatMap((topic, index) => topic.runIds.map((id) => [id, index] as const)),
  );
  const groups = new Map<number, TopicTurn[]>();
  for (const turn of turns) {
    const directoryIndex = assignments.get(turn.runId);
    if (directoryIndex === undefined) continue;
    const list = groups.get(directoryIndex);
    if (list) list.push(turn);
    else groups.set(directoryIndex, [turn]);
  }
  return Array.from(groups, ([directoryIndex, assigned], index) => {
    const topic = directory.topics[directoryIndex]!;
    return {
      directoryIndex,
      title: topic.title,
      turns: assigned,
      separate: directoryIndex > 0 && index > 0 && topic.runIds.length === 1,
    };
  });
}

export function topicTurns(
  rows: readonly ThreadStructureVisibleTurnItem[],
  runs: ThreadStructure["runs"],
) {
  const ordinals = new Map(runs.map((run) => [run.id, run.ordinal]));
  const turns: TopicTurn[] = [];
  for (const row of rows) {
    const item = row.item;
    if (
      row.visibility !== "local" ||
      item.type !== "user_message" ||
      !item.runId ||
      item.createdBy !== "user" ||
      item.scheduledTaskId ||
      item.idleCompaction ||
      item.workflowScript ||
      item.senderThreadId
    )
      continue;
    const number = ordinals.get(item.runId);
    if (number === undefined) continue;
    if (!cleanTopicText(item.text)) continue;
    turns.push({ id: item.messageId, runId: item.runId, number });
  }
  return turns;
}

export function topicSegments(topic: ThreadTopic) {
  const segments: { first: TopicTurn; last: TopicTurn }[] = [];
  for (const turn of topic.turns) {
    const last = segments.at(-1);
    if (last && turn.number <= last.last.number + 1) last.last = turn;
    else segments.push({ first: turn, last: turn });
  }
  return segments.map(({ first, last }) => ({
    first,
    last,
    range: first.number === last.number ? String(first.number) : `${first.number}–${last.number}`,
  }));
}
export function topicRange(topic: ThreadTopic) {
  return topicSegments(topic)
    .map((s) => s.range)
    .join("、");
}

/** 每个已挂载的会话单独持有一个导航对象。滚动不触发整个 ChatView 更新。 */
export function createTopicNavigation() {
  let selected: MessageId | null = null;
  let reveal: ((id: MessageId) => void) | null = null;
  const subscribers = new Set<() => void>();
  function update(id: MessageId | null) {
    if (selected === id) return;
    selected = id;
    for (const fn of subscribers) fn();
  }
  return {
    update,
    current: () => selected,
    subscribe(listener: () => void) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    bind(navigate: (id: MessageId) => void) {
      reveal = navigate;
      return () => {
        if (reveal === navigate) {
          reveal = null;
          update(null);
        }
      };
    },
    jump(id: MessageId) {
      reveal?.(id);
    },
  };
}
export type TopicNavigation = ReturnType<typeof createTopicNavigation>;
