import { useAtomValue } from "@effect/atom-react";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronDownIcon, Clock3Icon } from "lucide-react";
import { useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { useQuietThreadProjection } from "../../state/entities";
import { serverEnvironment } from "../../state/server";
import { InlineButton } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  estimateRunCostUsd,
  formatEstimatedCost,
  getRunReports,
  measureRun,
  outputRate,
  TIME_BUCKETS,
  type RunReport,
} from "./runInsights.logic";

const buckets = {
  model: { label: msg("Model activity"), color: "bg-primary" },
  tool: { label: msg("Tools"), color: "bg-success" },
  wait: { label: msg("Waiting"), color: "bg-warning" },
  parallel: { label: msg("Parallel"), color: "bg-foreground/60" },
  other: { label: msg("Unattributed"), color: "bg-foreground/20" },
};

function RunBreakdown({
  report,
  total,
}: {
  readonly report: RunReport;
  readonly total: ReturnType<typeof getRunReports>["total"];
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const duration = report.end - report.start;
  const { primary, longest, totals } = measureRun(
    report.start,
    report.end,
    report.items,
    report.turns,
  );
  const known = TIME_BUCKETS.filter((bucket) => totals[bucket] > 0);
  const { usage } = report;
  const exact = (value: number | null) => (value === null ? "–" : value.toLocaleString(locale));
  const share = (amount: number) => Math.round((amount / duration) * 100);
  const tokens = [
    gt`Input ${{ count: exact(usage.input) }}`,
    gt`Output ${{ count: exact(usage.output) }}`,
    usage.cached !== null ? gt`Cache read ${{ count: exact(usage.cached) }}` : null,
    usage.written !== null ? gt`Cache write ${{ count: exact(usage.written) }}` : null,
    usage.reasoning !== null ? gt`Reasoning ${{ count: exact(usage.reasoning) }}` : null,
    usage.extra !== null ? gt`Additional usage ${{ count: exact(usage.extra) }}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      data-run-breakdown
      className="flex w-full flex-col gap-2 rounded-xl border border-border/60 bg-muted/25 p-3 text-xs text-muted-foreground"
    >
      {duration > 0 && totals.other !== duration ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-1.5">
            <strong className="font-medium text-foreground">
              {gt`${{ category: m(buckets[primary].label) }} took ${{ percent: share(totals[primary]) }}% of this turn`}
            </strong>
            {longest && (
              <span className="truncate">{gt`Longest step · ${{ step: m(longest.phase.label) }} · ${{ duration: formatDuration(longest.duration, m) }}`}</span>
            )}
          </div>
          <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full">
            {known.map((key) => (
              <span
                key={key}
                className={buckets[key].color}
                style={{ width: `${(totals[key] / duration) * 100}%` }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {known.map((key) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <i aria-hidden className={cn("size-1.5 rounded-full", buckets[key].color)} />
                {m(buckets[key].label)} {formatDuration(totals[key], m)}
              </span>
            ))}
          </div>
        </>
      ) : (
        <span>{gt`No step timings available`}</span>
      )}
      <div className="border-t border-border/60 pt-2">
        <div className="wrap-anywhere">
          {report.model}
          {report.effort ? ` · ${report.effort}` : null} · {tokens}
        </div>
        {usage.models.length === 0 && (
          <div>{gt`Model and effort follow the original request.`}</div>
        )}
        {total.counted > 0 && (
          <div>{gt`Loaded turns with complete usage: ${{ counted: total.counted }}/${{ runs: total.runs }} · Input ${{ input: exact(total.input) }} · Output ${{ output: exact(total.output) }}`}</div>
        )}
      </div>
    </div>
  );
}

export function RunInsights({
  threadRef,
  runId,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly runId: RunId;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const [open, setOpen] = useState(false);
  const thread = useQuietThreadProjection(threadRef);
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(threadRef.environmentId));
  const index = thread ? getRunReports(thread.projection) : null;
  const report = index?.reports.get(runId);
  if (!index || !report) return null;
  const { usage } = report;
  const duration = report.end - report.start;
  const timing = usage.outputTiming;
  const rate = timing ? outputRate(timing) : null;
  const count = (n: number | null) => (n === null ? "–" : formatContextWindowTokens(n, locale));
  const cache = usage.cacheRate === null ? "–" : `${usage.cacheRate}%`;
  const cost =
    settings && usage.complete ? estimateRunCostUsd(report.turns, settings, report.fast) : null;
  return (
    <div data-run-insights className="contents text-2xs text-muted-foreground tabular-nums">
      <span className="max-w-48 truncate font-medium text-foreground/75">
        {report.model}
        {report.effort ? ` · ${report.effort}` : null}
      </span>
      {usage.input !== null || usage.output !== null ? (
        <>
          <span>{gt`In ${{ tokens: count(usage.input) }}`}</span>
          <span>{gt`Out ${{ tokens: count(usage.output) }}`}</span>
          <span>{gt`Cache ${{ cache }}`}</span>
          {cost !== null && (
            <SharedTooltipTrigger
              render={<span className="whitespace-nowrap" />}
              label={gt`Estimated main agent token cost. Actual charges may vary.`}
            >
              {formatEstimatedCost(cost)}
            </SharedTooltipTrigger>
          )}
        </>
      ) : null}
      {timing && rate !== null && (
        <SharedTooltipTrigger
          render={<span className="whitespace-nowrap" />}
          label={
            timing.estimated
              ? gt`Estimated from eligible model requests, including time to first token.`
              : gt`Output tokens per second of streaming, excluding time to first token.`
          }
        >
          {timing.estimated ? "≈" : ""}
          {rate.toFixed(1)} tok/s
        </SharedTooltipTrigger>
      )}
      {!usage.complete && <span>{gt`Incomplete usage`}</span>}
      <InlineButton
        type="button"
        tone="muted"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        aria-label={gt`Turn timing and usage`}
      >
        <Clock3Icon className="mr-0.5 size-3" aria-hidden />
        {formatDuration(duration, m)}
        <ChevronDownIcon className={cn("size-3", open && "rotate-180")} aria-hidden />
      </InlineButton>
      {open && <RunBreakdown report={report} total={index.total} />}
    </div>
  );
}
