import type {
  ProviderUsageLimitsUpdate,
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import {
  CREDIT_RATE_MAX_AGE_MS,
  usingPlanCredits,
  planUsageWindows,
} from "@t3tools/shared/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const WINDOW_KIND_ORDER: Record<ServerProviderUsageWindow["kind"], number> = {
  session: 0,
  weekly: 1,
  monthly: 2,
  other: 3,
};

export function clampPercent(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
}

function sortWindows(
  windows: Iterable<ServerProviderUsageWindow>,
): ReadonlyArray<ServerProviderUsageWindow> {
  return [...windows].toSorted(
    (left, right) =>
      WINDOW_KIND_ORDER[left.kind] - WINDOW_KIND_ORDER[right.kind] ||
      left.id.localeCompare(right.id),
  );
}

export function makeUsageLimits(input: {
  readonly checkedAt: string;
  readonly windows: Iterable<ServerProviderUsageWindow>;
}): ServerProviderUsageLimits {
  return { checkedAt: input.checkedAt, windows: sortWindows(input.windows) };
}

export function makeUnavailableUsageLimits(input: {
  readonly checkedAt: string;
  readonly reason: "unsupported" | "probeFailed";
  readonly message?: string;
}): ServerProviderUsageLimits {
  return {
    checkedAt: input.checkedAt,
    windows: [],
    unavailable: {
      reason: input.reason,
      ...(input.message ? { message: input.message } : {}),
    },
  };
}

// A token tick advances the display timestamp for the whole snapshot. Keep
// the actual probe and window times server-side, including across metadata refreshes.
const probes = new WeakMap<
  ServerProviderUsageLimits["windows"],
  ServerProviderUsageLimits | null
>();
const updateTimes = new WeakMap<ServerProviderUsageWindow, string>();
// A usage or health check can omit the workspace id. Its windows are fresh, but
// the retained id still dates from the last probe that supplied it.
const retainedWorkspaceTime = new WeakMap<ServerProviderUsageLimits["windows"], string>();
// A fallback credential can report its own limits after a workspace confirmed no budgets.
export const workspaceUsage = new WeakMap<ServerProviderUsageLimits, ServerProviderUsageLimits>();

export type UsageReport = ServerProvider & { readonly partial?: boolean };

// A probe can confirm a streamed refill without changing any displayed field.
export function usageProbeTime(provider: ServerProvider, field: "usage" | "workspace" = "usage") {
  const limits = provider.usageLimits;
  if (!limits) return;
  const original = probes.get(limits.windows);
  const probe = original === undefined ? limits : original;
  if (!probe) return;
  return field === "workspace"
    ? (retainedWorkspaceTime.get(probe.windows) ?? probe.checkedAt)
    : probe.checkedAt;
}

export function usageReports(provider: ServerProvider): UsageReport[] {
  const limits = provider.usageLimits;
  if (!limits) return [provider];
  const probe = probes.get(limits.windows);
  if (probe === undefined) return [provider];
  const reports: UsageReport[] = probe ? [{ ...provider, usageLimits: probe }] : [];
  for (const [checkedAt, windows] of Map.groupBy(
    planUsageWindows(provider.driver, limits.windows),
    (w) => updateTimes.get(w),
  )) {
    if (checkedAt && (!probe || checkedAt > probe.checkedAt))
      reports.push({ ...provider, partial: true, usageLimits: { checkedAt, windows } });
  }
  return reports;
}

export function applyUsageLimitsUpdate(input: {
  readonly previous: ServerProviderUsageLimits | undefined;
  readonly update: ProviderUsageLimitsUpdate;
  readonly checkedAt: string;
}): ServerProviderUsageLimits | undefined {
  const { previous, update } = input;
  const hasUsageCredits = update.hasUsageCredits ?? previous?.hasUsageCredits;
  const creditBalance =
    update.creditBalance === undefined ? previous?.creditBalance : update.creditBalance;
  const creditsChanged =
    hasUsageCredits !== previous?.hasUsageCredits || creditBalance !== previous?.creditBalance;
  if (
    (!creditsChanged && update.windows.length === 0) ||
    previous?.unavailable?.reason === "unsupported"
  ) {
    return previous;
  }
  if (update.windows.length === 0 && previous) {
    return { ...previous, checkedAt: input.checkedAt, hasUsageCredits, creditBalance };
  }
  const merged = new Map(previous?.windows.map((window) => [window.id, window] as const));
  // Codex repeats unchanged limits on token ticks; avoid allocating snapshots for no-ops.
  let changed = creditsChanged;
  for (const window of update.windows) {
    const existing = merged.get(window.id);
    const next: ServerProviderUsageWindow = {
      ...window,
      usedPercent: clampPercent(window.usedPercent),
      ...(window.resetsAt === undefined && existing?.resetsAt !== undefined
        ? { resetsAt: existing.resetsAt }
        : {}),
      ...(window.windowDurationMins === undefined && existing?.windowDurationMins !== undefined
        ? { windowDurationMins: existing.windowDurationMins }
        : {}),
    };
    if (existing === undefined || !usageWindowEquals(existing, next)) {
      updateTimes.set(next, input.checkedAt);
      merged.set(window.id, next);
      changed = true;
    }
  }
  if (!changed && previous !== undefined) {
    return previous;
  }
  const unavailable =
    previous === undefined ? { reason: "probeFailed" as const } : previous.unavailable;
  const limits = makeUsageLimits({ checkedAt: input.checkedAt, windows: merged.values() });
  const probe = previous && probes.get(previous.windows);
  probes.set(limits.windows, probe === undefined ? (previous ?? null) : probe);
  return {
    ...limits,
    ...(hasUsageCredits !== undefined ? { hasUsageCredits } : {}),
    ...(creditBalance !== undefined ? { creditBalance } : {}),
    ...(previous?.resetCredits !== undefined ? { resetCredits: previous.resetCredits } : {}),
    ...(previous?.zeroSpendCap ? { zeroSpendCap: true } : {}),
    ...(unavailable !== undefined ? { unavailable } : {}),
  };
}

function usageWindowEquals(a: ServerProviderUsageWindow, b: ServerProviderUsageWindow): boolean {
  return (
    a.id === b.id &&
    a.kind === b.kind &&
    a.label === b.label &&
    a.usedPercent === b.usedPercent &&
    a.overageAllowed === b.overageAllowed &&
    (a.modelIds === b.modelIds ||
      (a.modelIds !== undefined &&
        b.modelIds !== undefined &&
        a.modelIds.length === b.modelIds.length &&
        a.modelIds.every((id, index) => id === b.modelIds?.[index]))) &&
    (a.providerIds === b.providerIds ||
      (a.providerIds !== undefined &&
        b.providerIds !== undefined &&
        a.providerIds.length === b.providerIds.length &&
        a.providerIds.every((id, index) => id === b.providerIds?.[index]))) &&
    a.resetsAt === b.resetsAt &&
    a.windowDurationMins === b.windowDurationMins
  );
}

export function resolveUsageLimitsAfterProbe(input: {
  readonly published: ServerProviderUsageLimits | undefined;
  readonly probed: ServerProviderUsageLimits | undefined;
  readonly retainedWorkspace?: ServerProvider | undefined;
}): ServerProviderUsageLimits | undefined {
  const { published, probed, retainedWorkspace } = input;
  if (probed && retainedWorkspace?.auth.workspaceId) {
    retainedWorkspaceTime.set(
      probed.windows,
      usageProbeTime(retainedWorkspace, "workspace") ?? retainedWorkspace.checkedAt,
    );
  }
  if (!published) return probed;
  const previous = probes.get(published.windows);
  if (
    published.unavailable &&
    (published.unavailable.reason !== "probeFailed" || previous === undefined)
  )
    return probed;
  if (probed?.unavailable?.reason === "probeFailed") return published;
  if (
    probed &&
    !probed.unavailable &&
    !probed.needsUsageAccess &&
    Date.parse(published.checkedAt) > Date.parse(probed.checkedAt)
  ) {
    const credits = {
      creditBalance: published.creditBalance,
      ...(published.hasUsageCredits === undefined
        ? {}
        : { hasUsageCredits: published.hasUsageCredits }),
    };
    // A tick during a probe only supersedes the windows it updated.
    if (
      previous !== undefined &&
      (!previous || previous.unavailable || previous.checkedAt < probed.checkedAt)
    ) {
      const merged = new Map(probed.windows.map((window) => [window.id, window]));
      for (const window of published.windows) {
        if ((updateTimes.get(window) ?? "") > probed.checkedAt) merged.set(window.id, window);
      }
      const windows = sortWindows(merged.values());
      probes.set(windows, probed);
      return { ...probed, ...credits, checkedAt: published.checkedAt, windows };
    }
    return { ...probed, ...credits, checkedAt: published.checkedAt, windows: published.windows };
  }
  return probed;
}

/** What a provider reports when its limits need the user's usage access first. */
const needsUsageAccessLimits: Effect.Effect<ServerProviderUsageLimits> = Effect.map(
  DateTime.now,
  (now) => ({ checkedAt: DateTime.formatIso(now), windows: [], needsUsageAccess: true }),
);

/** Runs a limits read that opens the provider's own sign-in files only once the user allows usage access. */
export const withUsageAccess = <E, R>(
  usageAccess: Effect.Effect<boolean>,
  read: Effect.Effect<ServerProviderUsageLimits, E, R>,
): Effect.Effect<ServerProviderUsageLimits, E, R> =>
  Effect.flatMap(usageAccess, (allowed) => (allowed ? read : needsUsageAccessLimits));

export type CreditSamples = readonly {
  readonly at: number;
  readonly balance: number;
  readonly increaseSeenAt?: number;
}[];

// 符号键只随服务端快照传递，普通 JSON 响应不包含余额历史。
export const creditHistory = Symbol("creditHistory");
export type CreditSource = Pick<
  ServerProvider,
  "driver" | "instanceId" | "auth" | "usageLimits"
> & {
  readonly creditSamples?: CreditSamples | undefined;
};

// Codex 同一周期的重置时间偶尔会前后浮动几秒。只对积分历史放宽比较，保留原始显示时间。
const CREDIT_RESET_TOLERANCE_MS = 5_000;

export function sameCreditWindow(
  prior: Pick<ServerProviderUsageLimits, "windows"> | undefined,
  limits: ServerProviderUsageLimits | undefined,
) {
  return prior?.windows.some(
    (window) =>
      window.usedPercent >= 100 &&
      (!window.resetsAt ||
        (limits && Date.parse(window.resetsAt) > Date.parse(limits.checkedAt))) &&
      limits?.windows.some(
        (next) =>
          next.id === window.id &&
          next.usedPercent >= 100 &&
          (next.resetsAt === window.resetsAt ||
            (next.resetsAt !== undefined &&
              window.resetsAt !== undefined &&
              Math.abs(Date.parse(next.resetsAt) - Date.parse(window.resetsAt)) <=
                CREDIT_RESET_TOLERANCE_MS)),
      ),
  );
}

export const CREDIT_HISTORY_MS = 7 * CREDIT_RATE_MAX_AGE_MS;

export interface CreditIdentity {
  readonly email: string;
  readonly workspaceId?: string | undefined;
}

export interface CreditPeriod extends CreditIdentity {
  readonly windows: ServerProviderUsageLimits["windows"];
  readonly samples: CreditSamples;
  readonly closed?: boolean | undefined;
}

export function legacyCreditPeriods(
  previous: CreditSource | undefined,
  current: Pick<ServerProvider, "instanceId" | "driver">,
): readonly CreditPeriod[] {
  const prior = previous?.usageLimits;
  if (!previous || !prior) return [];
  const checked = Date.parse(prior.checkedAt);
  const email = previous.auth.email?.trim().toLowerCase();
  if (
    previous.instanceId !== current.instanceId ||
    previous.driver !== current.driver ||
    previous.auth.status !== "authenticated" ||
    !email ||
    typeof prior.creditBalance !== "number" ||
    !usingPlanCredits(prior, checked)
  )
    return [];
  const samples = previous.creditSamples;
  const last = samples?.at(-1);
  const valid =
    samples &&
    last?.at === checked &&
    last.balance === prior.creditBalance &&
    samples.every((sample, index) => {
      const before = samples[index - 1];
      return (
        sample.at >= checked - CREDIT_RATE_MAX_AGE_MS &&
        (!before || (sample.at >= before.at && sample.balance <= before.balance))
      );
    });
  return [
    {
      email,
      workspaceId: previous.auth.workspaceId,
      windows: prior.windows,
      samples: valid ? samples : [{ at: checked, balance: prior.creditBalance }],
    },
  ];
}

export function trackCreditUsage(
  limits: ServerProviderUsageLimits | undefined,
  previous: CreditSamples = [],
  beforeNotification?: ServerProviderUsageLimits,
) {
  const at = Date.parse(limits?.checkedAt ?? "");
  const balance = limits?.creditBalance;
  const minute = 60_000;
  if (!limits || typeof balance !== "number" || !usingPlanCredits(limits, at)) {
    return {
      samples: [],
      limits: limits?.creditRate ? { ...limits, creditRate: undefined } : limits,
    };
  }
  const last = previous.at(-1);
  const cutoff = at - CREDIT_RATE_MAX_AGE_MS;
  // 并发会话偶尔重发较早的高余额。主动查询直接采信，推送的上涨需在 30 秒后仍能观测到。
  if (beforeNotification && last && balance > last.balance && at >= last.at && last.at >= cutoff) {
    const increaseSeenAt = last.increaseSeenAt ?? at;
    if (at - increaseSeenAt < 30_000) {
      return {
        samples: [...previous.slice(0, -1), { ...last, increaseSeenAt }],
        limits: beforeNotification,
      };
    }
  }

  const reset = !last || at < last.at || last.at < cutoff || balance > last.balance;
  const samples = reset
    ? []
    : previous.slice(
        Math.max(
          0,
          previous.findIndex((s) => s.at >= at - CREDIT_HISTORY_MS),
        ),
      );
  // 连续相同的读数只保留扣减时刻和末次确认。同一分钟内的扣减合并，保留窗口起点。
  if (samples.length > 1 && samples.at(-2)!.balance === samples.at(-1)!.balance) {
    samples.pop();
  }
  const latest = samples.at(-1);
  if (
    samples.length > 1 &&
    latest &&
    balance < latest.balance &&
    Math.floor(latest.at / minute) === Math.floor(at / minute)
  ) {
    samples.pop();
  }
  if (samples.at(-1)?.at !== at || samples.at(-1)?.balance !== balance) {
    samples.push({ at, balance });
  }
  // 保留一周余额，但估算和旧版状态缓存都只取最近一天。跨过边界的扣减归入首次观测时间。
  const day = samples.slice(
    Math.max(
      0,
      samples.findLastIndex((s) => s.at <= cutoff),
    ),
  );
  if (day[0]!.at < cutoff) day[0] = { at: cutoff, balance: day[0]!.balance };
  const start = day[0]!;
  const elapsed = at - start.at;
  const perHour = elapsed > 0 ? ((start.balance - balance) * 60 * minute) / elapsed : 0;
  const spent = samples.at(-2)?.balance === balance ? samples.at(-2)! : samples.at(-1)!;
  const creditRate =
    elapsed >= minute && Number.isFinite(perHour) && perHour > 0
      ? {
          perHour,
          observedMs: elapsed,
          lastSpentAt: DateTime.formatIso(DateTime.makeUnsafe(spent.at)),
        }
      : undefined;
  const tracked = { ...limits, creditRate, [creditHistory]: day };
  return { samples, limits: tracked };
}
