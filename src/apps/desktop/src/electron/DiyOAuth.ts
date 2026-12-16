// oxlint-disable effecttsgo/node-builtin-import -- 独立进程通过管道关闭感知 Electron 异常退出。
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";
import { app, ipcMain } from "electron";
import type { ClerkBridge } from "@clerk/electron";

const openChannel = "clerk:oauth-transport:open";

export function withDiyOAuthCallback(
  executable: string,
  callbackScript: string,
  profile: string,
  guardScript: string,
  create: () => ClerkBridge,
): ClerkBridge {
  const register = app.setAsDefaultProtocolClient;
  const handle = ipcMain.handle;
  const args = [`--user-data-dir=${profile}`, callbackScript, "--"];
  // 只清理旧版指向同一可执行文件、入口和资料目录的注册。
  if (app.isDefaultProtocolClient("t3code-dev", executable, args)) {
    app.removeAsDefaultProtocolClient("t3code-dev", executable, args);
  }
  let cancel: (() => void) | undefined;

  const login = async (
    event: Electron.IpcMainInvokeEvent,
    url: unknown,
    open: Parameters<typeof handle>[1],
  ) => {
    if (
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      event.sender.getType() !== "window" ||
      !event.senderFrame.url.startsWith("t3code://app/") ||
      typeof url !== "string" ||
      new URL(url).protocol !== "https:"
    ) {
      throw new Error("无效的登录请求。");
    }
    if (cancel) throw new Error("请先完成当前登录，或等待三分钟后重试。");
    const guard = NodeChildProcess.spawn(
      NodePath.join(
        NodeProcess.env.ProgramFiles ?? "C:\\Program Files",
        "PowerShell",
        "7",
        "pwsh.exe",
      ),
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        guardScript,
        "-Executable",
        executable,
        "-CallbackScript",
        callbackScript,
        "-UserData",
        profile,
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    const ready = Promise.withResolvers<void>();
    const stopped = new Promise<number | null>((resolve) => {
      guard.once("error", () => resolve(null));
      guard.once("close", resolve);
    });
    const interrupted = stopped.then((code) => {
      throw new Error(
        code === 0 ? "登录已取消。" : "无法切换登录回调，请重开定制版检查协议恢复情况。",
      );
    });
    const stop = () => {
      if (!guard.stdin.writableEnded) guard.stdin.end();
    };
    cancel = stop;
    const timeout = AbortSignal.timeout(10000);
    timeout.addEventListener("abort", stop);
    const sender = event.sender;
    sender.once("destroyed", stop);
    sender.once("render-process-gone", stop);
    const onNavigate = (details: Electron.WebContentsDidStartNavigationEventParams) => {
      if (details.isMainFrame && !details.isSameDocument) stop();
    };
    sender.on("did-start-navigation", onNavigate);
    let output = "";
    guard.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      if (output.trim() === "READY") ready.resolve();
    });
    let result: unknown;
    try {
      await Promise.race([ready.promise, interrupted]);
      timeout.removeEventListener("abort", stop);
      if (guard.stdin.writableEnded || !app.isDefaultProtocolClient("t3code", executable, args)) {
        throw new Error("Windows 未将本次登录回调指向定制版。");
      }
      result = await Promise.race([open(event, url), interrupted]);
    } finally {
      timeout.removeEventListener("abort", stop);
      sender.removeListener("destroyed", stop);
      sender.removeListener("render-process-gone", stop);
      sender.removeListener("did-start-navigation", onNavigate);
      stop();
      await stopped;
      cancel = undefined;
    }
    if ((await stopped) !== 0) throw new Error("登录回调恢复失败，请重开定制版。");
    return result;
  };

  // Clerk 在同步初始化时注册默认程序，只有 open 真正发起浏览器授权。
  // 保留 SDK 原来的请求标识、回调校验、超时和会话存储。
  try {
    app.setAsDefaultProtocolClient = () => false;
    ipcMain.handle = (channel, listener) =>
      handle.call(
        ipcMain,
        channel,
        channel === openChannel ? (event, url: unknown) => login(event, url, listener) : listener,
      );
    const bridge = create();
    return {
      ...bridge,
      cleanup() {
        cancel?.();
        bridge.cleanup();
      },
    };
  } finally {
    ipcMain.handle = handle;
    app.setAsDefaultProtocolClient = register;
  }
}
