import { describe, expect, it } from "vite-plus/test";
import { createBreakTimer } from "./DesktopBreakReminder.ts";

function simulateWork() {
  const timer = createBreakTimer();
  let now = 0;
  const reminders: number[] = [];
  function sample(idleSeconds: number) {
    if (timer.sample(now * 1000, idleSeconds)) reminders.push(now);
    now += 15;
  }
  function workUntil(seconds: number) {
    while (now <= seconds) sample(0);
  }
  return { workUntil, sample, reminders, reset: timer.reset };
}

describe("定制版休息提醒", () => {
  it("持续工作时每 45 分钟只提醒一次", () => {
    const session = simulateWork();
    session.workUntil(91 * 60);
    expect(session.reminders).toEqual([45 * 60, 90 * 60]);
  });

  it("到点时已经离开则等回来再提醒，短暂停顿不清零", () => {
    const session = simulateWork();
    session.workUntil(43 * 60);
    for (let idle = 15; idle <= 180; idle += 15) session.sample(idle);
    expect(session.reminders).toEqual([]);
    session.sample(0);
    expect(session.reminders).toEqual([46 * 60 + 15]);
  });

  it("空闲满 5 分钟后重新计时，覆盖两次采样之间恢复操作的情况", () => {
    for (const pause of [285, 300, 600]) {
      const session = simulateWork();
      session.workUntil(44 * 60);
      for (let idle = 15; idle <= pause; idle += 15) session.sample(idle);
      const returnedAt = 44 * 60 + pause + 15;
      session.workUntil(returnedAt + 45 * 60);
      expect(session.reminders).toEqual([returnedAt + 45 * 60]);
    }
  });

  it("锁屏或睡眠中断上一轮，即使很快返回也不会补发", () => {
    const session = simulateWork();
    session.workUntil(44 * 60 + 45);
    session.reset();
    session.workUntil(90 * 60);
    expect(session.reminders).toEqual([90 * 60]);
  });
});
