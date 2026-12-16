import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ElectronApp from "../../electron/ElectronApp.ts";
import { loadWindowsTaskbarBadge } from "../../electron/WindowsTaskbarBadge.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { SET_NOTIFICATION_BADGE_CHANNEL } from "../channels.ts";

const NotificationBadge = Schema.Struct({
  count: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2_147_483_647 })),
  image: Schema.NullOr(
    Schema.String.check(
      Schema.isMaxLength(16_384),
      Schema.isPattern(/^data:image\/png;base64,[a-z0-9+/]+={0,2}$/i),
    ),
  ),
});

function applyElectronBadge(
  platform: NodeJS.Platform,
  { count, image }: typeof NotificationBadge.Type,
): void {
  try {
    if (platform === "win32") {
      if (Electron.app.setBadgeCount?.(count)) return;
      const overlay = count > 0 && image ? Electron.nativeImage.createFromDataURL(image) : null;
      for (const window of Electron.BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) {
          window.setOverlayIcon(
            overlay?.isEmpty() ? null : overlay,
            count > 0 ? `${count} threads with new notifications` : "",
          );
        }
      }
    } else if (platform === "darwin" || platform === "linux") {
      Electron.app.setBadgeCount(count);
    }
  } catch (error) {
    Effect.runSync(Effect.logWarning("Could not update notification badge", error));
  }
}

export const installNotificationBadge = Effect.fn("desktop.ipc.installNotificationBadge")(
  function* () {
    const ipc = yield* DesktopIpc.DesktopIpc;
    const app = yield* ElectronApp.ElectronApp;
    const platform = yield* HostProcess.Platform;
    const draw = platform === "win32" ? yield* loadWindowsTaskbarBadge() : undefined;
    const runSync = Effect.runSyncWith(yield* Effect.context<never>());
    let current: typeof NotificationBadge.Type | undefined;
    const apply = (badge: typeof NotificationBadge.Type) => {
      current = badge.count > 0 ? badge : undefined;
      // Electron 清零会直接移除各窗口的叠加图标，只有绘制数字时会强制缩到 16px。
      if (draw && badge.count > 0) {
        try {
          if (draw(badge.count)) return;
        } catch (error) {
          runSync(Effect.logWarning("高清任务栏角标绘制失败，将使用 Electron", error));
        }
      }
      applyElectronBadge(platform, badge);
    };
    const clear = () => {
      apply({ count: 0, image: null });
      for (const window of Electron.BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(SET_NOTIFICATION_BADGE_CHANNEL);
      }
    };
    yield* ipc.handle(
      DesktopIpc.makeIpcMethod({
        channel: SET_NOTIFICATION_BADGE_CHANNEL,
        payload: NotificationBadge,
        result: Schema.Void,
        handler: (badge) =>
          Effect.sync(() => {
            if (badge.count > 0 && Electron.BrowserWindow.getFocusedWindow()) clear();
            else apply(badge);
          }),
      }),
    );
    yield* app.on("browser-window-focus", clear);
    yield* app.on("before-quit", clear);
    if (draw) {
      const refresh = () => {
        if (current && !Electron.BrowserWindow.getFocusedWindow()) apply(current);
      };
      Electron.screen.on("display-metrics-changed", refresh);
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => Electron.screen.removeListener("display-metrics-changed", refresh)),
      );
    }
    yield* Effect.addFinalizer(() => Effect.sync(clear));
  },
);
