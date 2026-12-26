import { useAtomValue } from "@effect/atom-react";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useQuietThreadProjection } from "../../state/entities";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { formatPercent, formatTokens } from "@t3tools/shared/usageFormat";
import { useGT, useMessages } from "gt-react";
import { GaugeIcon, InfoIcon } from "lucide-react";
import { useId, useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { smoothCurvePath } from "../../lib/smoothCurve";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerControl } from "./ComposerControl";
import {
  formatEstimatedCost,
  getRunReports,
  recentOutputStats,
  summarizeLoadedReports,
} from "./runInsights.logic";

type Stats = NonNullable<ReturnType<typeof recentOutputStats>>;
type SummaryProps = {
  environmentId: EnvironmentId;
  index: ReturnType<typeof getRunReports>;
  stats: Stats | null;
};

function ContextMeter({ usage }: { usage: ContextWindowSnapshot }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { usedPercentage: percent, usedTokens, maxTokens } = usage;
  if (percent === null || !maxTokens) return null;
  const used = percent.toFixed(1);
  const left = (100 - Number(used)).toFixed(1);
  const label = gt`Context: ${{ used }}% used`;
  const color =
    percent >= 90 ? "text-error" : percent >= 80 ? "text-warning" : "text-muted-foreground";
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        render={
          <ComposerControl
            size="xs"
            className={cn("px-1.5 text-xs data-popup-open:bg-accent", color)}
          />
        }
        aria-label={label}
        data-composer-context
      >
        <svg
          className="size-3.5 -rotate-90"
          aria-hidden
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="8" cy="8" r="6.5" opacity="0.22" />
          <circle cx="8" cy="8" r="6.5" pathLength="100" strokeDasharray={`${percent} 100`} />
        </svg>
        <span className="hidden @min-[16rem]/controls:inline @max-[19rem]/controls:group-has-[+[data-composer-enhancement]]/metrics:hidden">
          {used}%
        </span>
      </PopoverTrigger>
      <PopoverPopup side="top" width="sm" padding="compact">
        <div className="grid gap-1.5 text-xs tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle>{gt`Context window`}</PopoverTitle>
            <span>{gt`${{ used }}% used`}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn(
                "h-full rounded-full",
                percent >= 90 ? "bg-error" : percent >= 80 ? "bg-warning" : "bg-primary",
              )}
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>
              {formatContextWindowTokens(usedTokens, locale, "k")} /{" "}
              {formatContextWindowTokens(maxTokens, locale, "k")}
            </span>
            <span className="text-muted-foreground">{gt`${{ left }}% left`}</span>
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function formatSpeed(value: number, estimated: boolean) {
  return `${estimated ? "≈" : ""}${value.toFixed(1)} tok/s`;
}

function SessionSummary({ environmentId, index, stats }: SummaryProps) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const { total, reports } = index;
  const { cost, cache } = summarizeLoadedReports(reports, settings);
  const cacheLabel = gt`Cache hit rate`;
  const coverage = (count: number) =>
    count > 0 && count < total.runs ? (
      <span className="me-2 text-2xs font-normal text-muted-foreground">
        {count}/{total.runs}
      </span>
    ) : null;
  const measured = (value: number | undefined) =>
    stats && value !== undefined ? formatSpeed(value, stats.latest.timing.estimated) : "–";
  return (
    <div className="grid gap-2 text-xs tabular-nums">
      <div className="flex items-center justify-between gap-2">
        <PopoverTitle>{gt`Session statistics`}</PopoverTitle>
        <span className="text-2xs text-muted-foreground">
          {gt`Loaded turns`} {total.runs}
        </span>
      </div>
      <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-1.5 text-muted-foreground [&>dd]:text-end [&>dd]:font-medium [&>dd]:text-foreground">
        <dt>
          <SharedTooltipTrigger
            render={<span className="cursor-help" />}
            label={gt`Loaded turns with complete usage: ${{ counted: total.counted }}/${{ runs: total.runs }} · Input ${{ input: total.input.toLocaleString(locale) }} · Output ${{ output: total.output.toLocaleString(locale) }}`}
          >
            {gt`Total tokens`}
          </SharedTooltipTrigger>
        </dt>
        <dd>
          {coverage(total.counted)}
          {total.counted ? formatTokens(total.input + total.output, locale) : "–"}
        </dd>
        <dt>
          <SharedTooltipTrigger
            render={<span className="cursor-help" />}
            label={gt`Estimated main agent token cost. Actual charges may vary.`}
          >
            {gt`Estimated API cost`}
          </SharedTooltipTrigger>
        </dt>
        <dd>
          {cost && coverage(cost.priced)}
          {cost ? formatEstimatedCost(cost.usd) : "–"}
        </dd>
        <dt>
          {cache ? (
            <SharedTooltipTrigger
              render={<span className="cursor-help" />}
              label={gt`Input: ${{ tokens: cache.input.toLocaleString(locale) }}, ${{ cached: cache.cached.toLocaleString(locale) }} cached`}
            >
              {cacheLabel}
            </SharedTooltipTrigger>
          ) : (
            cacheLabel
          )}
        </dt>
        <dd>
          {cache ? (
            <>
              {coverage(cache.counted)}
              <span className={green}>{formatPercent(cache.rate, 1, locale)}</span>
            </>
          ) : (
            "–"
          )}
        </dd>
        <dt>{gt`Average speed`}</dt>
        <dd>{measured(stats?.average)}</dd>
        <dt>{gt`Peak speed`}</dt>
        <dd>{measured(stats?.peak)}</dd>
        <dt>{gt`Latest speed`}</dt>
        <dd>
          <span className={stats ? "text-info-foreground" : undefined}>
            {measured(stats?.latest.rate)}
          </span>
        </dd>
      </dl>
    </div>
  );
}

const WIDTH = 224;
const HEIGHT = 44;
const blue = "text-info-foreground";
const green = "text-success-foreground";

function SpeedHistory({ stats }: { stats: Stats }) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const gradient = useId();
  const { recent, peak, average, count } = stats;
  const [selected, setSelected] = useState<Stats["latest"]["id"] | null>(null);
  const last = recent.length - 1;
  const index = selected === null ? last : recent.findIndex((item) => item.id === selected);
  const active = index < 0 ? last : index;
  const current = recent[active]!;
  const number = count - last + active;
  const model = current.effort ? `${stats.model} (${current.effort})` : stats.model;
  const time = new Date(current.end).toLocaleTimeString(locale, { hour12: false });
  const speed = formatSpeed(current.rate, current.timing.estimated);
  const cache = current.cache === null ? "–" : `${current.cache}%`;
  const hasCache = recent.some((item) => item.cache !== null);
  const output = current.output === null ? "–" : current.output.toLocaleString(locale);
  const duration = gt`Elapsed ${{ duration: formatDuration(current.duration, m) }}`;
  const details = current.timing.estimated
    ? gt`Estimated from eligible model requests, including time to first token.`
    : gt`Output tokens per second of streaming, excluding time to first token.`;
  const x = (i: number) => (i * WIDTH) / Math.max(1, last);
  const y = (rate: number) => HEIGHT * (1 - rate / peak);
  const line = smoothCurvePath(recent.map((item, i) => ({ x: x(i), y: y(item.rate) })));
  // 缓存缺报处断线，保留真实的 0% 和孤立样本。
  const segments: { x: number; y: number }[][] = [];
  for (const [i, item] of recent.entries()) {
    if (item.cache === null) continue;
    if (recent[i - 1]?.cache == null) segments.push([]);
    segments.at(-1)!.push({ x: x(i), y: HEIGHT * (1 - item.cache / 100) });
  }
  return (
    <div className="mt-2.5 grid gap-1.5 rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-2xs tabular-nums text-muted-foreground">
      <div className="flex items-center gap-2">
        <span className="me-auto font-semibold text-foreground">#{number}</span>
        <SharedTooltipTrigger render={<span className="truncate" />} label={model}>
          {model}
        </SharedTooltipTrigger>
        <span className="shrink-0">{time}</span>
      </div>
      {last > 0 && (
        <div className="relative mx-1">
          <svg
            aria-hidden
            viewBox={`0 -4 ${WIDTH} ${HEIGHT + 8}`}
            className="block w-full overflow-visible"
            fill="none"
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1" className={blue}>
                <stop stopColor="currentColor" stopOpacity=".23" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
              </linearGradient>
            </defs>
            <path d={`M0 ${HEIGHT}H${WIDTH}`} stroke="currentColor" opacity=".23" />
            <path d={`${line} L${WIDTH} ${HEIGHT} H0 Z`} fill={`url(#${gradient})`} />
            <path
              d={`M0 ${y(average)}H${WIDTH} M${x(active)} -3V${HEIGHT}`}
              stroke="currentColor"
              strokeDasharray="3 3"
              opacity=".55"
            />
            <path d={line} className={blue} stroke="currentColor" strokeWidth="1.7" />
            <g className={green} stroke="currentColor" strokeWidth="1.45">
              {segments.map((points) =>
                points.length === 1 ? (
                  <circle
                    key={points[0]!.x}
                    cx={points[0]!.x}
                    cy={points[0]!.y}
                    r="1.25"
                    fill="currentColor"
                  />
                ) : (
                  <path key={points[0]!.x} d={smoothCurvePath(points)} />
                ),
              )}
            </g>
            <g stroke="currentColor" strokeWidth="1.7" fill="var(--popover)">
              <circle className={blue} cx={x(active)} cy={y(current.rate)} r="3.1" />
              {current.cache !== null && (
                <circle
                  className={green}
                  cx={x(active)}
                  cy={HEIGHT * (1 - current.cache / 100)}
                  r="2.8"
                />
              )}
            </g>
          </svg>
          <input
            type="range"
            aria-label={gt`Measured turns`}
            aria-valuetext={`#${number} · ${time} · ${speed} · ${gt`Cache hit`} ${cache} · ${duration}`}
            className="absolute inset-0 size-full cursor-crosshair appearance-none rounded-sm bg-transparent focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-slider-thumb]:size-0 [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:opacity-0"
            dir="ltr"
            value={active}
            min={0}
            max={last}
            onChange={(event) => setSelected(recent[event.currentTarget.valueAsNumber]!.id)}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse" || event.buttons) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const nearest = Math.round(((event.clientX - rect.left) / rect.width) * last);
              setSelected(recent[nearest]?.id ?? null);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setSelected(null);
            }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        <span className="inline-flex items-center gap-1">
          <i aria-hidden className={cn("h-0.5 w-2 rounded-full bg-current", blue)} />
          {gt({ context: "output tokens per second" })`Speed`}{" "}
          <span className={cn("font-medium", blue)}>{speed}</span>
        </span>
        {hasCache && (
          <span className="inline-flex items-center gap-1">
            <i aria-hidden className={cn("h-0.5 w-2 rounded-full bg-current", green)} />
            {gt`Cache hit`} <span className={cn("font-medium", green)}>{cache}</span>
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 border-t border-border/65 pt-1.5">
        <span>{gt`Output ${{ count: output }}`}</span>
        <span>{duration}</span>
        <SharedTooltipTrigger
          render={
            <span
              className="ms-auto cursor-help"
              tabIndex={0}
              aria-label={gt`Turn timing and usage`}
            />
          }
          label={
            <span className="grid gap-1">
              <span>
                {gt`Measured turns`} {recent.length}
              </span>
              {details}
            </span>
          }
        >
          <InfoIcon className="size-3.5" aria-hidden />
        </SharedTooltipTrigger>
      </div>
    </div>
  );
}

function SpeedMeter(props: SummaryProps) {
  const gt = useGT();
  const { stats } = props;
  const speed = stats ? formatSpeed(stats.latest.rate, stats.latest.timing.estimated) : null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <ComposerControl
            size="xs"
            className="px-1.5 text-xs text-success-foreground hover:text-success-foreground data-popup-open:bg-accent dark:text-success-foreground @max-[15rem]/controls:group-has-[+[data-composer-enhancement]]/metrics:hidden"
          />
        }
        aria-label={speed ? `${gt`Latest output speed`} · ${speed}` : gt`Session statistics`}
        data-composer-speed
      >
        <GaugeIcon aria-hidden className="size-3.5" />
        {speed && (
          <span className="hidden @min-[25rem]/controls:inline @max-[28rem]/controls:group-has-[+[data-composer-enhancement]]/metrics:hidden">
            {speed}
          </span>
        )}
      </PopoverTrigger>
      <PopoverPopup side="top" width="md" className="w-72" padding="compact">
        <SessionSummary {...props} />
        {stats && <SpeedHistory stats={stats} />}
      </PopoverPopup>
    </Popover>
  );
}

export function ComposerMetrics({
  environmentId,
  context,
  threadRef,
}: {
  environmentId: EnvironmentId;
  context: ContextWindowSnapshot | null;
  threadRef: ScopedThreadRef;
}) {
  const projection = useQuietThreadProjection(threadRef)?.projection;
  if (!projection) return null;
  const index = getRunReports(projection);
  const stats = recentOutputStats(index.reports, projection.thread.activeProviderThreadId);
  const showSummary = stats !== null || index.total.counted > 0;
  if (context?.usedPercentage == null && !showSummary) return null;
  return (
    <div
      data-composer-metrics
      className="group/metrics me-auto hidden shrink-0 items-center tabular-nums @min-[10rem]/controls:flex"
    >
      {context && <ContextMeter usage={context} />}
      {showSummary && <SpeedMeter stats={stats} index={index} environmentId={environmentId} />}
    </div>
  );
}
