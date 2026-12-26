import type { OrchestrationV2PlanStep } from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import { useQuietThreadProjection, useQuietThreadShell } from "../../state/entities";
import { currentRunActivity, isToolActivity } from "./runActivity";
import { LiveRunProgress, RunProgress } from "./RunProgress";
import { CheckIcon, ChevronDownIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import { useState } from "react";

import { textDirection } from "~/textDirection";
import { cn } from "../../lib/utils";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { type TaskListPlan } from "../../session-logic";
import { Button } from "../ui/button";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const STATUS_LABEL = {
  pending: msg({ context: "task step that has not started" })`Pending`,
  running: msg("Running"),
  completed: msg("Completed"),
} satisfies Record<OrchestrationV2PlanStep["status"], string | Msg>;

/** The agent's latest task list; collapsed, or in a short card, it keeps only the current step. */
export function ThreadDetailsTasks({
  plan: latestPlan,
  compact,
  threadRef,
}: {
  readonly plan: TaskListPlan | null;
  readonly compact: boolean;
  readonly threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  const shell = useQuietThreadShell(threadRef);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const runId = shell?.runtime?.activeRunId ?? shell?.latestRun?.runId;
  const run = runId ? projection?.runs.findLast((candidate) => candidate.id === runId) : null;
  const plan = runId && latestPlan?.runId !== runId ? null : latestPlan;
  if (!plan && (!run || !shell)) return null;
  const steps = plan?.steps ?? [];
  const done = steps.filter((step) => step.status === "completed").length;
  const progress =
    shell && run
      ? {
          phase: currentRunActivity(shell, projection),
          start: run.requestedAt.epochMilliseconds,
          end: run.completedAt?.epochMilliseconds ?? null,
          tools:
            projection?.turnItems.filter((item) => item.runId === run.id && isToolActivity(item))
              .length ?? 0,
          done,
          total: steps.length,
        }
      : null;
  const live = shell && threadRuntimeIsActive(shell.runtime) && !progress?.end;
  const activity =
    progress &&
    (live ? (
      <LiveRunProgress {...progress} environmentId={threadRef.environmentId} />
    ) : (
      <RunProgress {...progress} now={progress.end ?? -1} />
    ));
  const current =
    steps.find((step) => step.status === "running") ??
    steps.find((step) => step.status === "pending");
  const count = (
    <span
      className={cn(
        "text-2xs font-medium tabular-nums",
        done === steps.length ? "text-success-foreground" : "text-muted-foreground",
      )}
    >
      {done}/{steps.length}
    </span>
  );

  if (compact && !activity) {
    const label = current?.text ?? gt`All done`;
    return (
      <ThreadDetailsSection
        headingId="thread-details-tasks-heading"
        title={gt`Tasks`}
        showHeading={false}
        data-thread-details-compact-rows
      >
        <div className="flex h-6 min-w-0 items-center gap-2 px-2.5 text-xs">
          <span className="shrink-0 text-muted-foreground">{gt`Tasks`}</span>
          <span
            className="min-w-0 flex-1 truncate text-left text-foreground/80"
            dir={textDirection(label)}
          >
            {label}
          </span>
          {count}
        </div>
      </ThreadDetailsSection>
    );
  }

  return (
    <ThreadDetailsSection
      headingId="thread-details-tasks-heading"
      title={gt`Task progress`}
      actions={
        plan && (
          <Button
            variant="ghost-muted"
            size="micro"
            aria-expanded={expanded}
            aria-label={
              expanded
                ? gt`Collapse tasks, ${{ done }} of ${{ total: steps.length }} completed`
                : gt`Expand tasks, ${{ done }} of ${{ total: steps.length }} completed`
            }
            onClick={() => setExpanded((value) => !value)}
          >
            {count}
            <ChevronDownIcon
              aria-hidden
              className={cn("size-3 shrink-0 transition-transform", !expanded && "-rotate-90")}
            />
          </Button>
        )
      }
    >
      {activity}
      {plan && (
        <ul
          data-thread-details-task-list
          className="relative flex max-h-48 flex-col overflow-y-auto text-xs"
        >
          {!activity && !expanded && !current ? (
            <li className="px-2.5 py-1 text-muted-foreground/60">{gt`All done`}</li>
          ) : null}
          {(expanded ? steps : current ? [current] : []).map((step) => (
            <li key={step.id} className="flex min-w-0 items-start gap-2 px-2.5 py-1">
              <span
                aria-hidden
                className={cn(
                  "flex h-4 shrink-0 items-center [&>svg]:size-3.5",
                  step.status === "completed"
                    ? "text-success"
                    : step.status === "running"
                      ? "text-primary"
                      : "text-muted-foreground/40",
                )}
              >
                {step.status === "completed" ? (
                  <CheckIcon />
                ) : step.status === "running" ? (
                  <CircleDotIcon />
                ) : (
                  <CircleIcon />
                )}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 wrap-anywhere",
                  step.status === "completed"
                    ? "text-muted-foreground/60"
                    : step.status === "running"
                      ? "text-foreground/90"
                      : "text-muted-foreground",
                )}
              >
                <span className="sr-only">{m(STATUS_LABEL[step.status])}: </span>
                {step.text}
              </span>
              {step.durationMs !== undefined ? (
                <span className="shrink-0 text-3xs/4 text-muted-foreground/50 tabular-nums">
                  {formatDuration(step.durationMs, m)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ThreadDetailsSection>
  );
}
