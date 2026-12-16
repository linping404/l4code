import { DIY_APP_ID } from "@t3tools/shared/diyBranding";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Electron from "electron";
import { msg } from "gt-i18n";

import * as ElectronPowerMonitor from "../electron/ElectronPowerMonitor.ts";
import { m } from "../i18n/messages.ts";
import * as DesktopEnvironment from "./DesktopEnvironment.ts";

const workMs = 45 * 60_000;
const breakMs = 5 * 60_000;

export function createBreakTimer() {
  let startedAt: number | undefined;
  let lastInputAt: number | undefined;

  function reset() {
    startedAt = undefined;
    lastInputAt = undefined;
  }

  function sample(now: number, idleSeconds: number) {
    const inputAt = now - idleSeconds * 1000;
    // 两次采样之间可能刚好休息满 5 分钟，又恢复了操作。
    if (lastInputAt !== undefined && (inputAt - lastInputAt >= breakMs || now < lastInputAt)) {
      reset();
    }
    lastInputAt = inputAt;
    if (idleSeconds * 1000 >= breakMs) {
      reset();
      return false;
    }
    if (idleSeconds >= 60) return false;
    startedAt ??= now;
    if (now - startedAt < workMs) return false;
    startedAt = now;
    return true;
  }

  return { reset, sample };
}

const showReminder = Effect.try({
  try: () => {
    const notification = new Electron.Notification({
      title: m(msg("Time for a break")),
      body: m(msg("You've been working for 45 minutes. Stretch and look away from the screen.")),
      silent: true,
    });
    notification.show();
  },
  catch: (cause) => ({ _tag: "BreakNotificationError" as const, cause }),
}).pipe(Effect.catch((error) => Effect.logWarning(error)));

export const listen = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  if (environment.appUserModelId !== DIY_APP_ID || !Electron.Notification.isSupported()) return;

  const monitor = yield* ElectronPowerMonitor.ElectronPowerMonitor;
  const timer = createBreakTimer();
  for (const event of ["lock-screen", "unlock-screen", "suspend", "resume"] as const) {
    yield* monitor.onSimpleEvent(event, timer.reset);
  }

  // 系统状态采样在省电模式下可能间隔 10 分钟，无法识别中途的短休息。
  yield* Effect.gen(function* () {
    while (true) {
      if ((yield* monitor.getSystemIdleState(60)) === "locked") {
        timer.reset();
      } else if (timer.sample(yield* Clock.currentTimeMillis, yield* monitor.getSystemIdleTime)) {
        yield* showReminder;
      }
      yield* Effect.sleep("15 seconds");
    }
  }).pipe(Effect.forkScoped);
});
