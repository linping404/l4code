import type { ServerProvider } from "@t3tools/contracts/server";
import { useGT } from "gt-react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ThreadDetailsUsageInput } from "./ThreadDetailsUsage";
import { useCreditSummary } from "../usage/useCreditSummary";
import { resolveComposerQuota } from "./ThreadDetailsUsage.logic";

export function ComposerQuotaRing(
  props: Omit<ThreadDetailsUsageInput, "contextWindow"> & {
    readonly providers: readonly ServerProvider[];
  },
) {
  const gt = useGT();
  const minute = useNowMinute();
  const now = Date.parse(`${minute}:00Z`);
  const provider = props.providers.find((entry) => entry.instanceId === props.providerInstanceId);
  const credits = useCreditSummary(
    provider?.driver === "codex" ? provider.usageLimits : undefined,
    now,
  );
  const limits = resolveComposerQuota(
    props.providerInstanceId,
    props.model,
    props.providers,
    props.sources,
    now,
  );
  const current = limits[0];
  if (!current) return null;
  const showCredits =
    credits?.active &&
    limits.some(
      (row) => row.left === 0 && (row.key === "native:primary" || row.key === "native:secondary"),
    ) &&
    !limits.some((row) => row.left === 0 && !row.key.startsWith("native:"));
  const { left, label } = current;
  return (
    <div
      data-composer-quota={showCredits ? "credits" : left}
      className={cn(
        "pointer-events-none absolute inset-0 z-20 rounded-[inherit]",
        showCredits
          ? "text-diy ring-1 ring-current/80 shadow-md shadow-current/25"
          : left <= 10
            ? "text-error"
            : left <= 20
              ? "text-warning"
              : "text-success",
      )}
    >
      {!showCredits && (
        <>
          <span className="sr-only">{gt`${{ label }}: ${{ left }}% left`}</span>
          {left > 0 && (
            <svg
              aria-hidden="true"
              className="absolute inset-0 size-full overflow-visible"
              style={{ filter: "drop-shadow(0 1px 3px currentColor)" }}
            >
              {/* 从左上圆角沿上边顺时针留出已用部分，输入框增高时仍按周长计量。 */}
              <rect
                width="100%"
                height="100%"
                style={{ rx: "var(--radius-2xl)" }}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                pathLength="100"
                strokeDasharray={`${left} 100`}
                strokeDashoffset={left - 100}
              />
            </svg>
          )}
        </>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="pointer-events-none absolute inset-0 cursor-help">
              {/* 只让圆角边线响应悬停，输入区和工具栏仍由原控件接收事件。 */}
              <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
                <rect
                  width="100%"
                  height="100%"
                  style={{ rx: "var(--radius-2xl)" }}
                  fill="none"
                  stroke="transparent"
                  strokeWidth="8"
                  pointerEvents="stroke"
                />
              </svg>
              {showCredits && (
                <span className="pointer-events-auto absolute right-5 top-0 max-w-[calc(100%-2.5rem)] -translate-y-1/2 truncate rounded-full bg-background px-2 text-2xs font-medium leading-4 tabular-nums">
                  {credits.label} {credits.summary}
                </span>
              )}
            </span>
          }
          aria-label={showCredits ? `${credits.label} ${credits.summary}` : gt`Usage limits`}
        />
        <TooltipPopup>
          <div className="flex flex-col gap-1 tabular-nums">
            {showCredits && (
              <span>
                {credits.label} {credits.summary}
              </span>
            )}
            {showCredits && credits.detail && <span>{credits.detail}</span>}
            {limits.map(({ key, label, left: amount, resetAt }) => (
              <span key={key}>
                {gt`${{ label }}: ${{ left: amount }}% left`}
                {resetAt
                  ? ` · ${gt`Resets ${{ when: new Date(resetAt).toLocaleString() }}`}`
                  : null}
              </span>
            ))}
          </div>
        </TooltipPopup>
      </Tooltip>
    </div>
  );
}
