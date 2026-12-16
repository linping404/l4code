// oxlint-disable effecttsgo/node-builtin-import -- ffi-rs needs a real filesystem path for the DLL.
import * as NodePath from "node:path";
import { app, BrowserWindow, screen } from "electron";
import * as Effect from "effect/Effect";

import { nativeWindowHandle } from "./WindowsForeground.ts";

const library = "l4-taskbar-badge";

export const loadWindowsTaskbarBadge = Effect.fn("desktop.windows.loadTaskbarBadge")(function* () {
  const ffi = yield* Effect.tryPromise({
    try: async () => {
      const api = await import("ffi-rs");
      api.open({
        library,
        path: NodePath.join(
          app.isPackaged ? process.resourcesPath : __dirname,
          "L4TaskbarBadge.dll",
        ),
      });
      return api;
    },
    catch: (cause) => ({ _tag: "TaskbarBadgeLoadError" as const, cause }),
  }).pipe(
    Effect.catch((error) => Effect.logWarning("高清任务栏角标不可用，将使用 Electron", error)),
  );
  if (!ffi) return undefined;
  const { DataType } = ffi;
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      try {
        ffi.load({
          library,
          funcName: "CloseTaskbarBadge",
          retType: DataType.Void,
          paramsType: [],
          paramsValue: [],
        });
      } finally {
        ffi.close(library);
      }
    }),
  );

  return (count: number) => {
    // 合并任务栏可能仍在主屏。最小化窗口的当前坐标可能是 -32000。
    const primary = screen.getPrimaryDisplay().scaleFactor;
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || (!window.isVisible() && !window.isMinimized())) continue;
      const display = screen.getDisplayMatching(window.getNormalBounds());
      const size = Math.min(64, Math.round(16 * Math.max(1, primary, display.scaleFactor)));
      const ok = ffi.load({
        library,
        funcName: "SetTaskbarBadge",
        retType: DataType.I32,
        paramsType: [DataType.BigInt, DataType.I32, DataType.I32],
        paramsValue: [nativeWindowHandle(window.getNativeWindowHandle()), count, size],
      });
      if (!ok) return false;
    }
    return true;
  };
});
