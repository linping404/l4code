import type { ServerProvider } from "@t3tools/contracts/server";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import { CREDIT_RATE_MAX_AGE_MS, usingPlanCredits } from "@t3tools/shared/usageLimits";
import {
  CREDIT_HISTORY_MS,
  sameCreditWindow,
  trackCreditUsage,
  type CreditIdentity,
  type CreditPeriod,
  type CreditSamples,
} from "./usageLimits.ts";

export interface CreditState {
  readonly periods: readonly CreditPeriod[];
  readonly identity?: CreditIdentity;
  readonly pending?: CreditSamples;
}

export function confirmedIdentity(
  auth: Pick<ServerProvider["auth"], "email" | "workspaceId"> | undefined,
  limits: ServerProviderUsageLimits | undefined,
): CreditIdentity | undefined {
  const email = auth?.email?.trim().toLowerCase();
  if (!email || !limits || limits.unavailable || limits.needsUsageAccess) return undefined;
  return { email, workspaceId: auth?.workspaceId };
}

export function updateCredits(
  state: CreditState,
  identity: CreditIdentity | undefined,
  limits: ServerProviderUsageLimits | undefined,
  beforeNotification?: ServerProviderUsageLimits,
) {
  const { periods } = state;
  if (
    !identity ||
    !limits ||
    limits.unavailable ||
    limits.needsUsageAccess ||
    (!identity.workspaceId && periods.some((p) => p.email === identity.email && p.workspaceId))
  ) {
    return {
      credits: { periods },
      limits:
        beforeNotification && limits?.creditRate ? { ...limits, creditRate: undefined } : limits,
    };
  }
  const at = Date.parse(limits.checkedAt);
  const prior = periods.find(
    (p) => !p.closed && p.email === identity.email && p.workspaceId === identity.workspaceId,
  );
  const last = prior?.samples.at(-1);
  if (last && at < last.at) {
    return {
      credits: beforeNotification ? state : { periods },
      limits: beforeNotification ?? limits,
    };
  }
  const active = usingPlanCredits(limits, at);
  // 只有明确的套餐恢复、积分撤回或归零才能结束一段记录。旧会话的百分比推送可能滞后。
  const ended =
    limits.creditBalance === 0 ||
    limits.hasUsageCredits === false ||
    (!beforeNotification &&
      limits.windows.length > 0 &&
      !limits.windows.some(
        (w) => w.usedPercent >= 100 && (!w.resetsAt || Date.parse(w.resetsAt) > at),
      ));
  if (!active || typeof limits.creditBalance !== "number") {
    const retained =
      prior && ended ? periods.map((p) => (p === prior ? { ...p, closed: true } : p)) : periods;
    return {
      credits: { periods: prunePeriods(retained, at), identity },
      limits: limits.creditRate ? { ...limits, creditRate: undefined } : limits,
    };
  }
  const continuous =
    prior && last && last.at >= at - CREDIT_RATE_MAX_AGE_MS && sameCreditWindow(prior, limits);
  const pending =
    beforeNotification && last && limits.creditBalance > last.balance ? state.pending : undefined;
  const samples = continuous ? (pending ?? prior.samples) : [];
  const tracked = trackCreditUsage(limits, samples, beforeNotification);
  if (beforeNotification && tracked.limits === beforeNotification) {
    return { credits: { periods, identity, pending: tracked.samples }, limits: tracked.limits };
  }
  const period = { ...identity, windows: limits.windows, samples: tracked.samples };
  const remaining = periods.filter((p) => p !== prior);
  if (prior && (!continuous || last.balance < limits.creditBalance)) {
    remaining.unshift({ ...prior, closed: true });
  }
  return {
    credits: { periods: prunePeriods([period, ...remaining], at), identity },
    limits: tracked.limits,
  };
}

function prunePeriods(periods: readonly CreditPeriod[], at: number) {
  const cutoff = at - CREDIT_HISTORY_MS;
  if (periods.every((p) => p.samples[0]!.at >= cutoff)) return periods;
  return periods.flatMap((p) => {
    if (p.samples.at(-1)!.at < cutoff) return [];
    if (p.samples[0]!.at >= cutoff) return [p];
    return [{ ...p, samples: p.samples.slice(p.samples.findIndex((s) => s.at >= cutoff)) }];
  });
}
