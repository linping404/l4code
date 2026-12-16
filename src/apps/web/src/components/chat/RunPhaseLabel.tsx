import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT, useMessages } from "gt-react";

import { useNowSecond } from "../../hooks/useNowSecond";
import { useAtomValue } from "@effect/atom-react";
import { isElectron } from "../../env";
import { runningThreadKeepAliveAtom } from "../../state/threads";
import { cn } from "../../lib/utils";
import { useQuietThreadProjection } from "../../state/entities";
import { currentRunActivity, formatRunClock, isLongWait, type RunPhase } from "./runActivity";

export function RunPhaseText({
  phase,
  now,
  compact = false,
}: {
  readonly phase: RunPhase;
  readonly now: number;
  readonly compact?: boolean;
}) {
  const m = useMessages();
  const gt = useGT();
  const delayed = isLongWait(phase, now);
  const label = phase.object ? `${m(phase.label)} · ${phase.object}` : m(phase.label);
  const elapsed = phase.since === null ? null : formatRunClock(now - phase.since);
  return (
    <span
      data-run-phase={phase.kind}
      className={cn(
        "inline-flex min-w-0 items-baseline gap-1.5",
        delayed && "text-warning-foreground",
      )}
      aria-description={
        delayed
          ? gt`The response is taking longer than usual. Check the connection or provider status.`
          : label
      }
    >
      <span className="truncate">{label}</span>
      {!compact && elapsed !== null ? (
        <span className="shrink-0 tabular-nums opacity-75">{elapsed}</span>
      ) : null}
    </span>
  );
}

interface LabelProps {
  readonly thread: EnvironmentThreadShell;
  readonly compact?: boolean | undefined;
  readonly detailOpen?: boolean;
}

/** 桌面端仅复用原生已保活的会话，远程列表不因显示阶段而下载完整历史。 */
export function RunPhaseLabel(props: LabelProps) {
  return isElectron && !props.detailOpen ? <DesktopLabel {...props} /> : <PhaseLabel {...props} />;
}

function DesktopLabel(props: LabelProps) {
  const kept = useAtomValue(runningThreadKeepAliveAtom);
  return (
    <PhaseLabel
      {...props}
      detailOpen={kept.get(props.thread.environmentId)?.has(props.thread.id) ?? false}
    />
  );
}

function PhaseLabel({ thread, compact, detailOpen }: LabelProps) {
  const detail = useQuietThreadProjection(
    detailOpen
      ? {
          environmentId: thread.environmentId,
          threadId: thread.id,
        }
      : null,
  );
  const phase = currentRunActivity(thread, detail?.projection ?? null);
  const now = toServerClock(thread.environmentId, useNowSecond());
  return <RunPhaseText phase={phase} now={now} compact={compact ?? false} />;
}
