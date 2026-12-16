import { useGT } from "gt-react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ThreadDetailsUsageInput } from "./ThreadDetailsUsage";
import { useCreditSummary } from "../usage/useCreditSummary";
import { resolveComposerQuota } from "./ThreadDetailsUsage.logic";

export function ComposerQuotaRing(props: Omit<ThreadDetailsUsageInput, "contextWindow">) {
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
  if (limits.length === 0) return null;
  const showCredits =
    credits?.active &&
    limits.some(
      (row) => row.left === 0 && (row.key === "native:primary" || row.key === "native:secondary"),
    ) &&
    !limits.some((row) => row.left === 0 && !row.key.startsWith("native:"));
  const left = Math.min(...limits.map((entry) => entry.left));
  return (
    <div
      data-composer-quota={showCredits ? "credits" : left}
      className={cn(
        "pointer-events-none absolute inset-0 z-20 rounded-[inherit] ring-1 ring-current/80 shadow-md shadow-current/25 transition-shadow motion-reduce:transition-none",
        showCredits
          ? "text-diy"
          : left <= 10
            ? "text-error"
            : left <= 20
              ? "text-warning"
              : "text-success",
      )}
    >
      {!showCredits && <span className="sr-only">{gt`Lowest remaining limit: ${{ left }}%`}</span>}
      <Tooltip>
        <TooltipTrigger
          render={
            showCredits ? (
              <span className="pointer-events-auto absolute right-5 top-0 max-w-[calc(100%-2.5rem)] -translate-y-1/2 cursor-help truncate rounded-full bg-background px-2 text-2xs font-medium leading-4 tabular-nums">
                {credits.label} {credits.summary}
              </span>
            ) : (
              <span className="pointer-events-auto absolute inset-x-4 -top-0.5 h-1 cursor-help" />
            )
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
