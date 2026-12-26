import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { CheckIcon, CircleAlertIcon, CirclePauseIcon } from "lucide-react";
import { useNowSecond } from "../../hooks/useNowSecond";
import { cn } from "../../lib/utils";
import { RunPhaseText } from "./RunPhaseLabel";
import { formatRunClock, isLongWait, type RunPhase } from "./runActivity";
import "./runProgress.css";

// 等面积采样单位球面。父元素转动，粒子无需在每帧重新布局。
const POINTS = Array.from({ length: 86 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 86;
  const r = Math.sqrt(1 - y * y);
  const angle = i * (Math.PI * (3 - Math.sqrt(5)));
  const x = r * Math.cos(angle);
  const z = r * Math.sin(angle);
  return `translate3d(${(13 * x).toFixed(2)}px, ${(13 * y).toFixed(2)}px, ${(13 * z).toFixed(2)}px)`;
});

function TaskGlobe({ paused }: { readonly paused: boolean }) {
  return (
    <span
      aria-hidden
      data-task-globe
      className="relative block size-8 shrink-0 rotate-[-20deg] [perspective:58px]"
    >
      <span
        data-task-orbit={!paused || undefined}
        className="absolute inset-0 [transform-style:preserve-3d]"
      >
        {POINTS.map((transform) => (
          <span
            key={transform}
            className="absolute top-[calc(50%-0.75px)] left-[calc(50%-0.75px)] size-[1.5px] rounded-full bg-current opacity-75"
            style={{ transform }}
          />
        ))}
      </span>
    </span>
  );
}

export interface ProgressInput {
  readonly phase: RunPhase;
  readonly start: number | null;
  readonly end: number | null;
  readonly tools: number;
  readonly done: number;
  readonly total: number;
}

export function LiveRunProgress({
  environmentId,
  ...props
}: ProgressInput & { readonly environmentId: EnvironmentId }) {
  const now = toServerClock(environmentId, useNowSecond());
  return <RunProgress {...props} now={now} active />;
}

export function RunProgress({
  phase,
  start,
  tools,
  done,
  total,
  now,
  active = false,
}: ProgressInput & {
  readonly now: number;
  readonly active?: boolean;
}) {
  const gt = useGT();
  const delayed = isLongWait(phase, now);
  const completed = phase.kind === "completed";
  const failed = phase.kind === "failed" || phase.kind === "offline";
  const waiting = phase.kind === "confirming" || phase.kind === "input";
  const Icon = completed ? CheckIcon : failed ? CircleAlertIcon : CirclePauseIcon;
  const percent = total ? Math.round((done * 100) / total) : null;
  return (
    <div data-task-progress={phase.kind} className="flex flex-col gap-2 px-2.5 pb-1 text-xs">
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className={cn(
            "shrink-0 text-foreground/75",
            (delayed || waiting) && "text-warning-foreground",
            failed && "text-error-foreground",
          )}
        >
          {active && !waiting && !failed ? (
            <TaskGlobe paused={delayed} />
          ) : (
            <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-current/50">
              <Icon aria-hidden className="size-4" />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <RunPhaseText phase={phase} now={now} />
          {delayed ? (
            <span className="mt-0.5 text-2xs text-muted-foreground">{gt`Check the connection or provider`}</span>
          ) : null}
        </div>
        {percent !== null && (
          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">{percent}%</span>
        )}
      </div>
      {percent !== null && (
        <div className="relative h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-foreground/25" style={{ width: `${percent}%` }} />
          <div data-task-ticks className="absolute inset-0 text-foreground/60" />
        </div>
      )}
      <div className="flex items-center justify-between gap-1 text-2xs tabular-nums text-muted-foreground">
        <span>{gt`Tool calls ${{ tools }}`}</span>
        {start !== null && now >= start && (
          <span>{gt`Elapsed ${{ duration: formatRunClock(now - start) }}`}</span>
        )}
      </div>
    </div>
  );
}
