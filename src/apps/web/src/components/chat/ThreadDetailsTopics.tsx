import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveThreadTopicModelSelection } from "@t3tools/shared/serverSettings";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { useGT, useMessages } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { ChevronDownIcon, CornerUpRightIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { type CSSProperties, useState, useSyncExternalStore } from "react";

import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { cn } from "../../lib/utils";
import { useEnvironmentProviders } from "../../state/environments";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQuery } from "../../state/query";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  readThreadShell,
  useProject,
  useServerConfigs,
  useQuietThreadProjection,
  useQuietThreadVisibleTurnItems,
} from "../../state/entities";
import { Button, InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { textGenerationFailureMessage } from "./textGenerationFailureMessage";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  groupThreadTopics,
  topicRange,
  topicSegments,
  topicTurns,
  type ThreadTopic,
  type TopicNavigation,
} from "./threadTopics.logic";

// 仅移动右侧主题列表，避免 scrollIntoView 同时滚动聊天区域或整张卡片。
function revealActiveTopic(selected: HTMLDivElement | null) {
  const container = selected?.parentElement;
  if (!container || !selected) return;
  const bounds = container.getBoundingClientRect();
  const row = selected.getBoundingClientRect();
  if (row.bottom > bounds.bottom) container.scrollTop += row.bottom - bounds.bottom;
  else if (row.top < bounds.top) container.scrollTop -= bounds.top - row.top;
}

export function ThreadDetailsTopics({
  threadRef,
  projectId,
  navigation,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly navigation: TopicNavigation;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const detail = useQuietThreadProjection(threadRef);
  const rows = useQuietThreadVisibleTurnItems(threadRef);
  const current = useSyncExternalStore(
    navigation.subscribe,
    navigation.current,
    navigation.current,
  );
  const [collapsed, setCollapsed] = useState(false);
  const [ignored, setIgnored] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState(false);
  const openThread = useNewThreadHandler();
  const { environmentId, threadId } = threadRef;
  const config = useServerConfigs().get(environmentId);
  const providers = useEnvironmentProviders().get(environmentId);
  const activeProject = useProject(scopeProjectRef(environmentId, projectId));
  const isArchivedThread = detail?.projection.thread.archivedAt != null;
  const canStartTopicThread = activeProject !== null && activeProject.archivedAt == null;
  const enabled =
    config?.environment.capabilities.threadTopics === true &&
    resolveThreadTopicModelSelection(
      resolveProjectSettings(config.settings, projectId).settings,
      providers ?? [],
      projectId,
    ) !== null;
  const { data: status } = useEnvironmentQuery(
    enabled
      ? orchestrationEnvironment.v2.threadTopics({ environmentId, input: { threadId } })
      : null,
  );
  const canRebuild = useAtomValue(
    orchestrationEnvironment.v2.rebuildThreadTopics.permissionAtom(environmentId),
  );
  const rebuild = useAtomCommand(orchestrationEnvironment.v2.rebuildThreadTopics);
  const [confirming, setConfirming] = useState(false);
  const [requestFailed, setRequestFailed] = useState(false);
  const rebuildLabel = gt`Reorganize topics`;
  const organize = async () => {
    setConfirming(false);
    setRequestFailed(false);
    const result = await rebuild({ environmentId, input: { threadId } });
    setRequestFailed(result._tag === "Failure");
  };
  if (!enabled || !detail || !status) return null;
  const turns = topicTurns(rows, detail.projection.runs);
  const newest = turns.at(-1);
  if (!newest) return null;
  const topics = groupThreadTopics(turns, status.directory);
  const latest = topics.find((topic) => topic.turns.at(-1)?.id === newest.id);
  const active = current
    ? topics.find((topic) => topic.turns.some((turn) => turn.id === current))
    : latest;
  const suggest =
    !isArchivedThread &&
    !status.busy &&
    !status.failed &&
    !requestFailed &&
    active === latest &&
    latest?.separate &&
    latest.turns.length === 1 &&
    ignored !== newest.id;
  const startTopic = async (topic: ThreadTopic) => {
    if (preparing) return;
    const sourceTitle = readThreadShell(threadRef)?.title ?? detail?.projection.thread.title;
    if (!sourceTitle) {
      setFailed(true);
      return;
    }
    setPreparing(true);
    setFailed(false);
    try {
      const reference = threadContextRecord(threadRef, sourceTitle);
      const thread = formatComposerContextReference(reference);
      const range = topicRange(topic);
      const prompt =
        topic.turns[0]!.number === topic.turns.at(-1)!.number
          ? gt`Continue the discussion from turn ${{ range }} in ${{ thread }}.`
          : gt`Continue the discussion from turns ${{ range }} in ${{ thread }}.`;
      const draft = await openThread(scopeProjectRef(environmentId, projectId), {
        prompt: prompt + "\n",
        threadContexts: [reference],
      });
      if (!draft) setFailed(true);
    } catch {
      setFailed(true);
    }
    setPreparing(false);
  };
  const label = gt`Conversation topics`;
  const actionLabel = gt`Continue discussing this topic in a new thread`;
  return (
    <ThreadDetailsSection
      headingId="thread-details-topics-heading"
      title={label}
      actions={
        <>
          {canRebuild && !isArchivedThread && (
            <SharedTooltipTrigger
              label={rebuildLabel}
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={rebuildLabel}
                  disabled={status.busy}
                  onClick={() => setConfirming(!confirming)}
                />
              }
            >
              <RefreshCwIcon aria-hidden className="size-3.5" />
            </SharedTooltipTrigger>
          )}
          <Button
            variant="ghost-muted"
            size="icon-micro"
            aria-expanded={!collapsed}
            aria-label={label}
            onClick={() => setCollapsed(!collapsed)}
          >
            <ChevronDownIcon aria-hidden className={cn("size-3.5", collapsed && "-rotate-90")} />
          </Button>
        </>
      }
    >
      {confirming && !status.busy && (
        <div className="flex flex-wrap items-center gap-2 px-2.5 pb-2 text-2xs text-muted-foreground">
          <span>{gt`Send excerpts from all finished turns to the topic model? Long threads use multiple requests.`}</span>
          <InlineButton type="button" onClick={() => void organize()}>
            {rebuildLabel}
          </InlineButton>
          <InlineButton
            type="button"
            tone="muted"
            onClick={() => setConfirming(false)}
          >{gt`Cancel`}</InlineButton>
        </div>
      )}
      {status.busy ? (
        <p
          role="status"
          className="px-2.5 pb-1 text-2xs text-muted-foreground"
        >{gt`Organizing topics…`}</p>
      ) : (
        (requestFailed || status.failed) && (
          <p role="alert" className="px-2.5 pb-1 text-2xs text-error-foreground">
            {textGenerationFailureMessage(
              resolve,
              requestFailed ? undefined : status.failureReason,
              gt`Could not organize topics. Check the model or try again.`,
            )}
          </p>
        )
      )}
      {collapsed ? null : (
        <div
          data-thread-topic-list
          className="max-h-48 overflow-x-hidden overflow-y-auto overscroll-contain"
        >
          {topics.map((topic) => {
            const first = topic.turns[0]!;
            const segments = topicSegments(topic);
            const highlighted = current ? topic.turns.find((turn) => turn.id === current) : newest;
            const selected = active === topic;
            // 按完整目录用黄金角分配色相，加载更早的轮次时保留原色。
            const hue = (258 + topic.directoryIndex * 137.508) % 360;
            return (
              <div
                key={first.id}
                ref={selected ? revealActiveTopic : undefined}
                style={
                  {
                    "--topic-color": `light-dark(oklch(0.48 0.13 ${hue}), oklch(0.8 0.12 ${hue}))`,
                  } as CSSProperties
                }
                className={cn(
                  "group/topic grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center rounded-lg pb-1.5",
                  selected && "bg-(--topic-color)/10",
                )}
              >
                <ThreadDetailsControl
                  part="title"
                  className="min-h-0"
                  size="xs"
                  variant="ghost"
                  aria-current={selected ? "location" : undefined}
                  onClick={() => navigation.jump(first.id)}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-1.5 size-1.5 shrink-0 rounded-full bg-current text-(--topic-color)",
                      selected && "ring-3 ring-current/20",
                    )}
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-start text-xs whitespace-normal text-(--topic-color) wrap-anywhere",
                      selected && "font-semibold",
                    )}
                  >
                    {topic.title}
                  </span>
                </ThreadDetailsControl>
                {canStartTopicThread ? (
                  <div className="shrink-0 opacity-0 group-hover/topic:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                    <SharedTooltipTrigger
                      label={actionLabel}
                      render={
                        <Button
                          size="icon-micro"
                          variant="ghost-muted"
                          disabled={preparing}
                          aria-label={actionLabel}
                          onClick={() => void startTopic(topic)}
                        />
                      }
                    >
                      <CornerUpRightIcon aria-hidden className="size-3.5" />
                    </SharedTooltipTrigger>
                  </div>
                ) : null}
                <div className="col-span-2 flex min-w-0 flex-wrap gap-x-3 gap-y-1 ps-6.5 pe-2 pt-0.5 text-2xs tabular-nums">
                  {segments.map((segment) => {
                    const isCurrent =
                      selected &&
                      highlighted &&
                      highlighted.number >= segment.first.number &&
                      highlighted.number <= segment.last.number;
                    return (
                      <InlineButton
                        key={segment.first.id}
                        type="button"
                        tone="muted"
                        aria-current={isCurrent ? "location" : undefined}
                        onClick={() => navigation.jump(segment.first.id)}
                      >
                        <span className={cn(isCurrent && "text-(--topic-color)")}>
                          {segment.first === segment.last
                            ? gt`Turn ${{ count: segment.range }}`
                            : gt`Turns ${{ range: segment.range }}`}
                        </span>
                      </InlineButton>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {suggest && !collapsed && (
        <div className="flex items-center gap-0.5 pt-1.5 ps-2 text-2xs text-muted-foreground">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-0.5 wrap-anywhere [--inline-button-text-align:start] [--inline-button-white-space:normal]">
            <span>{gt`Topic changed.`}</span>
            <InlineButton
              type="button"
              tone="info"
              className="max-w-full"
              disabled={preparing}
              onClick={() => void startTopic(latest)}
            >{gt`Start a new thread with context?`}</InlineButton>
          </div>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-micro"
            aria-label={gt`Dismiss topic suggestion`}
            onClick={() => setIgnored(newest.id)}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      )}
      {failed && (
        <p
          role="alert"
          className="px-2.5 text-2xs text-error-foreground"
        >{gt`Could not open the new draft. Your conversation is unchanged.`}</p>
      )}
    </ThreadDetailsSection>
  );
}
