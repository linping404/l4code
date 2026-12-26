import { describe, expect, it } from "vite-plus/test";
import { RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { makeThreadFixture } from "../../test-fixtures";
import { listRecentThreads } from "./useRecentThreads";

const sent = "2026-01-01T00:00:00Z";
const completed = "2026-01-01T00:05:00Z";
const now = Date.parse("2026-01-03T00:05:00Z");
const hour = 3600000;
const thread = {
  ...makeThreadFixture({ id: ThreadId.make("recent") }),
  latestUserAuthoredMessageAt: sent,
  lastVisitedAt: completed,
  latestRun: {
    runId: RunId.make("first"),
    status: "completed" as const,
    requestedAt: sent,
    startedAt: sent,
    completedAt: completed,
    assistantMessageId: null,
  },
};
const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const input = { threads: [thread], marks: {}, visits: {}, hours: 8, now };
const turn = listRecentThreads({ ...input, now: Date.parse(completed) }).read.get(key)!;

describe("最近会话", () => {
  it("只阅读历史记录不加入，主动发送后按发送顺序排列，排除置顶", () => {
    const recent = new Date(now - hour).toISOString();
    const old = { ...thread, lastVisitedAt: recent, pinnedAt: recent };
    const other = { ...thread, id: ThreadId.make("other"), latestUserAuthoredMessageAt: recent };
    const first = {
      ...thread,
      id: ThreadId.make("first"),
      latestUserAuthoredMessageAt: new Date(now).toISOString(),
      pinnedAt: sent,
    };
    const automatic = {
      ...thread,
      id: ThreadId.make("automatic"),
      latestUserAuthoredMessageAt: null,
      latestUserMessageAt: recent,
    };
    expect(
      listRecentThreads({ ...input, threads: [old, other, automatic, first] }).threads,
    ).toEqual([other]);
    const unpinned = { ...first, pinnedAt: null };
    expect(listRecentThreads({ ...input, threads: [other, unpinned] }).threads).toEqual([
      unpinned,
      other,
    ]);
  });
  it("从阅读离开时间计时，恰好到期移出，延长保留时间可恢复", () => {
    const marks = { [key]: { turn, at: now - 8 * hour, cleared: false } };
    expect(listRecentThreads({ ...input, marks, now: now - 1 }).threads).toEqual([thread]);
    expect(listRecentThreads({ ...input, marks }).threads).toEqual([]);
    expect(listRecentThreads({ ...input, marks, hours: 9 }).threads).toEqual([thread]);
  });
  it.each([
    { remoteWorking: true },
    { hasPendingApprovals: true },
    { hasPendingUserInput: true },
    { pendingGuestMessageCount: 1 },
    { lastVisitedAt: sent },
  ])("运行、等待和未读可手动移除 %o", (patch) => {
    const row = { ...thread, ...patch };
    const list = listRecentThreads({
      ...input,
      threads: [row],
      marks: { [key]: { turn, at: now, cleared: true } },
    });
    expect(listRecentThreads({ ...input, threads: [row] }).threads).toEqual([row]);
    expect(list.threads).toEqual([]);
    expect(list.read.size).toBe(0);
  });
  it("手动清空只针对该轮，旧服务端可按请求时间和本机访问记录判断", () => {
    const marks = { [key]: { turn, at: now, cleared: true } };
    expect(listRecentThreads({ ...input, marks }).threads).toEqual([]);
    const again = { ...thread, latestUserAuthoredMessageAt: new Date(now).toISOString() };
    expect(listRecentThreads({ ...input, marks, threads: [again] }).threads).toEqual([again]);
    const { latestUserAuthoredMessageAt: _sent, lastVisitedAt: _visit, ...legacy } = thread;
    expect(
      listRecentThreads({ ...input, threads: [legacy], visits: { [key]: sent } }).threads,
    ).toEqual([legacy]);
  });
});
