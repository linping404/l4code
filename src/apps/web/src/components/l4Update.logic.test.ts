import type { L4UpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it } from "vite-plus/test";
import { isL4ReleaseDismissed, shouldShowL4UpdateNotice } from "./l4Update.logic";

function makeState(overrides: Partial<L4UpdateState> = {}): L4UpdateState {
  return {
    status: "available",
    version: "0.2.4",
    format: "zip",
    percent: 0,
    error: "",
    mode: "self",
    modeReason: "",
    autoCheck: true,
    dismissedVersion: "",
    snoozeUntil: 0,
    canMoveToApplications: false,
    detail: "",
    ...overrides,
  };
}

describe("l4Update.logic", () => {
  it("hides sidebar notice for dev and unsupported installations", () => {
    expect(shouldShowL4UpdateNotice(makeState({ mode: "dev" }), 1000)).toBe(false);
    expect(shouldShowL4UpdateNotice(makeState({ mode: "unsupported" }), 1000)).toBe(false);
  });

  it("respects dismiss and snooze expiry for available releases", () => {
    expect(shouldShowL4UpdateNotice(makeState(), 1000)).toBe(true);

    const dismissed = makeState({ dismissedVersion: "0.2.4", snoozeUntil: 0 });
    expect(isL4ReleaseDismissed(dismissed, 1000)).toBe(true);
    expect(shouldShowL4UpdateNotice(dismissed, 1000)).toBe(false);

    const snoozed = makeState({ dismissedVersion: "0.2.4", snoozeUntil: 5000 });
    expect(shouldShowL4UpdateNotice(snoozed, 4999)).toBe(false);
    expect(shouldShowL4UpdateNotice(snoozed, 5000)).toBe(true);

    // 下一版本不受旧版本忽略影响
    const nextVersion = makeState({ version: "0.2.5", dismissedVersion: "0.2.4", snoozeUntil: 0 });
    expect(shouldShowL4UpdateNotice(nextVersion, 1000)).toBe(true);
  });

  it("keeps sidebar notice visible during active updates and actionable errors", () => {
    for (const status of ["downloading", "preparing", "staged", "ready", "restarting"] as const) {
      expect(shouldShowL4UpdateNotice(makeState({ status }), 1000)).toBe(true);
    }
    expect(shouldShowL4UpdateNotice(makeState({ status: "error", error: "locked" }), 1000)).toBe(
      true,
    );
    expect(
      shouldShowL4UpdateNotice(makeState({ status: "error", error: "rolled-back" }), 1000),
    ).toBe(true);
    expect(shouldShowL4UpdateNotice(makeState({ status: "error", error: "check" }), 1000)).toBe(
      false,
    );
  });
});
