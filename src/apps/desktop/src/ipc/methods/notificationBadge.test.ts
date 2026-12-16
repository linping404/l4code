import * as Effect from "effect/Effect";
import { beforeEach, expect, vi } from "vite-plus/test";
import { it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";

const native = vi.hoisted(() => ({
  setBadgeCount: vi.fn(),
  setOverlayIcon: vi.fn(),
  draw: vi.fn(() => 1),
  close: vi.fn(),
  scale: vi.fn(() => 1.75),
  isVisible: () => false,
  isMinimized: () => true,
  getNormalBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
  getNativeWindowHandle: () => Buffer.from([7, 0, 0, 0, 0, 0, 0, 0]),
  isDestroyed: vi.fn(() => false),
  getFocusedWindow: vi.fn(() => null as object | null),
  image: { isEmpty: vi.fn(() => false) },
  createFromDataURL: vi.fn(),
  webContents: { send: vi.fn() },
  listeners: new Map<string, () => void>(),
}));
vi.mock("ffi-rs", () => ({
  open: vi.fn(),
  load: native.draw,
  close: native.close,
  DataType: { BigInt: 16, I32: 1, Void: 7 },
}));
vi.mock("electron", () => ({
  app: {
    setBadgeCount: native.setBadgeCount,
    on: (event: string, listener: () => void) => native.listeners.set(event, listener),
    removeListener: (event: string) => native.listeners.delete(event),
  },
  screen: {
    getPrimaryDisplay: () => ({ scaleFactor: native.scale() }),
    getDisplayMatching: () => ({ scaleFactor: 1.25 }),
    on: (event: string, listener: () => void) => native.listeners.set(event, listener),
    removeListener: (event: string) => native.listeners.delete(event),
  },
  BrowserWindow: {
    getFocusedWindow: native.getFocusedWindow,
    getAllWindows: () => [native],
  },
  nativeImage: { createFromDataURL: native.createFromDataURL },
}));

import * as ElectronApp from "../../electron/ElectronApp.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import { installNotificationBadge } from "./notificationBadge.ts";

const badge = { count: 2, image: "data:image/png;base64,aGVsbG8=" };

beforeEach(() => {
  vi.clearAllMocks();
  native.getFocusedWindow.mockReturnValue(null);
  native.isDestroyed.mockReturnValue(false);
  native.image.isEmpty.mockReturnValue(false);
  native.createFromDataURL.mockReturnValue(native.image);
  native.setBadgeCount.mockImplementation(() => true);
  native.listeners.clear();
});

it.effect.each(["linux", "win32"] as const)("validates and clears badges on %s", (platform) =>
  Effect.gen(function* () {
    const handlers = new Map<string, DesktopIpc.DesktopIpcHandleListener>();
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* installNotificationBadge();
        const handler = handlers.get("desktop:set-notification-badge")!;
        const event = { sender: { id: 1 } };
        for (const invalid of [
          { ...badge, count: -1 },
          { ...badge, count: 0.5 },
          { ...badge, count: Infinity },
          { ...badge, image: "https://example.com/icon.png" },
          { ...badge, image: `data:image/png;base64,${"a".repeat(16_384)}` },
        ]) {
          yield* Effect.promise(() => expect(handler(event, invalid)).rejects.toBeDefined());
        }
        expect(native.setBadgeCount).not.toHaveBeenCalled();
        yield* Effect.promise(() => Promise.resolve(handler(event, badge)));
        expect(native.createFromDataURL).not.toHaveBeenCalled();
        expect(native.setOverlayIcon).not.toHaveBeenCalled();
        if (platform === "win32") {
          expect(native.draw).toHaveBeenCalledWith(
            expect.objectContaining({ paramsValue: [7n, 2, 28] }),
          );
          expect(native.setBadgeCount).not.toHaveBeenCalled();
          native.scale.mockReturnValueOnce(1);
          native.listeners.get("display-metrics-changed")!();
          expect(native.draw).toHaveBeenLastCalledWith(
            expect.objectContaining({ paramsValue: [7n, 2, 20] }),
          );
          native.draw.mockReturnValueOnce(0);
          yield* Effect.promise(() => Promise.resolve(handler(event, badge)));
          expect(native.setBadgeCount).toHaveBeenLastCalledWith(2);
          native.draw.mockReturnValueOnce(0);
          native.setBadgeCount.mockReturnValueOnce(false);
          yield* Effect.promise(() => Promise.resolve(handler(event, badge)));
          expect(native.setOverlayIcon).toHaveBeenCalledWith(native.image, expect.any(String));
        } else {
          expect(native.setBadgeCount).toHaveBeenLastCalledWith(2);
          expect(native.draw).not.toHaveBeenCalled();
        }
        native.listeners.get("browser-window-focus")!();
        native.draw.mockClear();
        native.listeners.get("display-metrics-changed")?.();
        expect(native.draw).not.toHaveBeenCalled();
        expect(native.setBadgeCount).toHaveBeenLastCalledWith(0);
        expect(native.webContents.send).toHaveBeenCalledWith("desktop:set-notification-badge");
        native.getFocusedWindow.mockReturnValue({});
        yield* Effect.promise(() => Promise.resolve(handler(event, badge)));
        expect(native.setBadgeCount).toHaveBeenLastCalledWith(0);
        expect(native.webContents.send).toHaveBeenCalledTimes(2);
        yield* Effect.promise(() => Promise.resolve(handler(event, { count: 0, image: null })));
        expect(native.webContents.send).toHaveBeenCalledTimes(2);
        native.getFocusedWindow.mockReturnValue(null);
        yield* Effect.promise(() => Promise.resolve(handler(event, badge)));
        native.listeners.get("before-quit")!();
        expect(native.setBadgeCount).toHaveBeenLastCalledWith(0);
      }),
    ).pipe(
      Effect.provideService(HostProcess.Platform, platform),
      Effect.provide([
        ElectronApp.layer,
        DesktopIpc.layerTest({
          handle: (channel, handler) => {
            handlers.set(channel, handler);
          },
          removeHandler: (channel) => {
            handlers.delete(channel);
          },
          on: vi.fn(),
          removeAllListeners: vi.fn(),
        }),
      ]),
    );
    expect(native.setBadgeCount).toHaveBeenLastCalledWith(0);
    expect(native.listeners.size).toBe(0);
    expect(native.close).toHaveBeenCalledTimes(platform === "win32" ? 1 : 0);
    expect(handlers.size).toBe(0);
  }),
);
