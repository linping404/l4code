import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import { CREDIT_RATE_MAX_AGE_MS, usingPlanCredits } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { msg, useGT, useMessages } from "gt-react";
import { useFormattingLocale } from "../../i18n/I18nProvider";

export function useCreditSummary(limits: ServerProviderUsageLimits | undefined, now: number) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  if (!limits || limits.unavailable || limits.needsUsageAccess) return null;
  const balance = limits.creditBalance;
  if (balance == null && !limits.hasUsageCredits) return null;
  const active = usingPlanCredits(limits, now);
  const format = (value: number) =>
    value > 0 && value < 1 ? "<1" : value.toLocaleString(locale, { maximumFractionDigits: 0 });
  const amount =
    balance === "unlimited" ? gt`Unlimited` : balance == null ? gt`Available` : format(balance);
  const label = gt`Credits`;
  const rate = limits.creditRate;
  const age = rate ? now - Date.parse(rate.lastSpentAt) : Infinity;
  const hours =
    active && typeof balance === "number" && rate && age < CREDIT_RATE_MAX_AGE_MS
      ? balance / rate.perHour
      : null;
  const duration =
    hours !== null && Number.isFinite(hours) && hours > 0
      ? hours < 0.1
        ? gt`Less than ${{ hours: (0.1).toLocaleString(locale) }} h left`
        : gt`≈${{ hours: hours.toLocaleString(locale, { maximumFractionDigits: 1 }) }} h left`
      : null;
  const minutes = Math.floor((rate?.observedMs ?? 0) / 60_000);
  const span =
    minutes === 0
      ? null
      : minutes % 60 === 0
        ? m(msg`${{ hours: minutes / 60 }}h`)
        : formatDuration(minutes * 60_000, m);
  const detail =
    duration && rate
      ? span
        ? gt`Average account usage over ${{ span }} ≈${{ rate: format(rate.perHour) }} credits/h`
        : gt`Average account usage ≈${{ rate: format(rate.perHour) }} credits/h`
      : active && typeof balance === "number"
        ? gt`Waiting for more usage data`
        : null;
  const summary = duration ? `${amount} · ${duration}` : amount;
  return { active, label, amount, duration, detail, summary };
}
