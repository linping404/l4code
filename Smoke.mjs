import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

const [source, executableArgument, artifacts, ...extra] = process.argv.slice(2);
assert(
  extra.length === 0 && [source, executableArgument, artifacts].every((value) => value && path.isAbsolute(value)),
  "用法：node Smoke.mjs <源码绝对路径> <包内可执行文件绝对路径> <截图输出目录绝对路径>",
);
const platform = process.platform;
assert(["win32", "darwin", "linux"].includes(platform), "仅支持 Windows、macOS 和 Linux");
const executable = fs.realpathSync(executableArgument);
const resources = path.resolve(path.dirname(executable), platform === "darwin" ? "../Resources" : "resources");
const { DIY_VERSION, DIY_APP_NAME } = await import(
  pathToFileURL(path.join(source, "packages/shared/src/diyBranding.ts"))
);
const { chromium } = createRequire(path.join(source, "apps/desktop/package.json"))("playwright-core");
const { extractFile } = createRequire(path.join(source, "scripts/package.json"))("@electron/asar");
const manifest = JSON.parse(extractFile(path.join(resources, "app.asar"), "package.json"));
assert.equal(manifest.version, DIY_VERSION, "安装包版本与源码不一致");
if (manifest.productName !== undefined) {
  assert.equal(manifest.productName, DIY_APP_NAME, "安装包产品名与源码不一致");
}
assert.match(manifest.l4CodeBaseVersion ?? "", /^\d+\.\d+\.\d+/, "安装包缺少 L4 资料隔离所需的上游版本");

const timeout = 60_000;
const noteText = "Release smoke test";

// 用安装包内的 Electron 载入原生终端，覆盖 ABI、ASAR 解包和 spawn-helper 执行权限。
async function checkTerminal(work, env) {
  const server = platform === "win32" ? "server.asar" : "app.asar";
  const modulePath = path.join(resources, server, "node_modules/node-pty");
  const probe = `
    const windows = process.platform === "win32";
    const command = "echo L4_TERMINAL_READY";
    const term = require(process.argv[1]).spawn(
      windows ? "cmd.exe" : "/bin/sh",
      windows ? ["/d", "/c", command] : ["-c", command],
      { cwd: process.cwd(), env: process.env, cols: 80, rows: 20 }
    );
    let output = "";
    term.onData(text => { output += text; });
    term.onExit(({ exitCode }) => {
      process.exit(exitCode === 0 && output.includes("L4_TERMINAL_READY") ? 0 : 1);
    });
  `;
  await promisify(execFile)(executable, ["--no-global-search-paths", "-e", probe, modulePath], {
    cwd: work, env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, timeout: 20_000, windowsHide: true,
  });
  console.log("包内终端命令执行通过。");
}

function makeEnvironment(work) {
  const env = {};
  const passthrough = platform === "win32"
    ? ["SystemRoot", "WINDIR", "COMSPEC", "PATHEXT", "OS", "SystemDrive", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS"]
    : ["DISPLAY", "XAUTHORITY"];
  for (const key of passthrough) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const windows = env.SystemRoot ?? env.WINDIR;
  if (platform === "win32") {
    assert(windows, "缺少 Windows 系统目录");
    env.Path = [windows, path.join(windows, "System32"),
      path.join(windows, "System32/WindowsPowerShell/v1.0")].join(";");
  } else {
    env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
    env.LANG = "en_US.UTF-8";
  }
  for (const [key, relative] of Object.entries({
    HOME: "User", USERPROFILE: "User", APPDATA: "User/AppData/Roaming",
    LOCALAPPDATA: "User/AppData/Local", TMPDIR: "Temp", TMP: "Temp", TEMP: "Temp",
    XDG_CONFIG_HOME: "User/.config", XDG_DATA_HOME: "User/.local/share",
    XDG_CACHE_HOME: "User/.cache", CODEX_HOME: "User/.codex", CLAUDE_CONFIG_DIR: "User/.claude",
    T3CODE_HOME: "Other", L4CODE_PROFILE_ROOT: "Profile",
  })) {
    env[key] = path.join(work, relative);
    fs.mkdirSync(env[key], { recursive: true });
  }
  env.T3CODE_TELEMETRY_ENABLED = "false";
  env.T3CODE_DISABLE_AUTO_UPDATE = "true";
  env.L4CODE_DISABLE_UPDATE_CHECK = "1";
  return env;
}

async function withTimeout(operation, ms, description) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(description)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function isRunning(child) {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

function startPackagedApp(env, work) {
  const child = spawn(executable, [
    "--disable-background-networking",
    "--no-proxy-server",
    "--host-resolver-rules=EXCLUDE 127.0.0.1, EXCLUDE localhost, MAP * ~NOTFOUND",
    "--remote-debugging-address=127.0.0.1",
    "--remote-debugging-port=0",
    ...(platform === "linux" ? ["--no-sandbox", "--password-store=basic"] : []),
    ...(platform === "darwin" ? ["--use-mock-keychain"] : []),
  ], {
    cwd: work,
    env,
    detached: platform !== "win32",
    stdio: ["ignore", "ignore", "pipe"],
  });
  const exited = new Promise((resolve) => {
    child.once("exit", resolve);
    child.once("error", resolve);
  });
  const endpoint = new Promise((resolve, reject) => {
    let tail = "";
    const onData = (chunk) => {
      tail = (tail + chunk.toString()).slice(-4096);
      const match = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)[\r\n]/i.exec(tail);
      if (match) {
        child.stderr.off("data", onData);
        child.stderr.resume();
        resolve(match[1]);
      }
    };
    child.stderr.on("data", onData);
    child.once("exit", (code, signal) => {
      reject(new Error(`应用在调试端口就绪前退出（${signal ?? code}）`));
    });
    child.once("error", (error) => reject(new Error(`无法启动安装包（${error.code ?? "未知错误"}）`)));
  });
  return { child, exited, endpoint };
}

async function closeApplication(browser, { child, exited }) {
  if (browser && isRunning(child)) {
    try {
      await withTimeout((async () => {
        const session = await browser.newBrowserCDPSession();
        await session.send("Browser.close");
      })(), 3_000, "应用未响应关闭命令");
    } catch {
      // 应用关闭调试连接时，关闭命令本身可能收到断开错误。
    }
    await withTimeout(exited, 8_000, "应用未退出").catch(() => {});
  }
  if (isRunning(child)) {
    if (platform === "win32") {
      const windows = process.env.SystemRoot ?? process.env.WINDIR;
      try {
        await promisify(execFile)(path.join(windows, "System32", "taskkill.exe"), [
          "/PID", String(child.pid), "/T", "/F",
        ], { timeout: 5_000, windowsHide: true });
      } catch {
        if (isRunning(child)) child.kill();
      }
    } else {
      // 进程组由本次启动创建，包含应用及其子进程。
      for (const signal of ["SIGTERM", "SIGKILL"]) {
        if (!isRunning(child)) break;
        try {
          process.kill(-child.pid, signal);
        } catch (error) {
          if (error.code !== "ESRCH") throw error;
        }
        await withTimeout(exited, 3_000, "应用未退出").catch(() => {});
      }
    }
  }
  child.stderr.destroy();
  if (browser) {
    await withTimeout(browser.close(), 3_000, "调试连接未关闭").catch(() => {});
  }
  assert(!isRunning(child), "应用进程未能退出");
}

async function checkApplication(work, env, restart) {
  const run = startPackagedApp(env, work);
  let browser;
  let page;
  let step = "等待应用的调试端口";
  let failure;
  try {
    const url = await withTimeout(run.endpoint, timeout, "等候 60 秒后应用仍未打开调试端口");
    step = "连接调试端口";
    browser = await chromium.connectOverCDP(url, { timeout });
    step = "等待首个应用窗口";
    const context = browser.contexts()[0];
    assert(context, "调试端口未提供应用窗口上下文");
    page = context.pages()[0] ?? await context.waitForEvent("page", { timeout });
    page.setDefaultTimeout(timeout);

    step = "打开合成的旧会话";
    await page.locator("li[data-thread-item]", { hasText: "Release launch check" }).first().click();
    await page.getByText("The release opens and shows this thread.", { exact: true }).first().waitFor();
    step = "检查 L4 更新入口、模式和包格式";
    const update = await page.evaluate(() => window.desktopBridge.l4Update({ action: "status" }));
    assert.equal(update.status, "idle");
    const deb = fs.existsSync(path.join(resources, "package-type")) &&
      fs.readFileSync(path.join(resources, "package-type"), "utf8").trim() === "deb";
    assert.equal(update.format, platform === "win32" ? "zip" : platform === "darwin" ? "dmg" : deb ? "deb" : "AppImage");
    if (platform === "linux" && executable.includes("/deb/")) assert.equal(update.format, "deb");
    assert.equal(update.mode, platform === "win32" ? "self" : "manual");
    assert.equal(update.autoCheck, true);
    step = "打开项目便签";
    const note = page.locator("button[data-sidebar-action-for]")
      .filter({ has: page.locator("svg.lucide-sticky-note") }).first();
    await note.focus();
    await note.press("Enter");
    const input = page.locator("textarea[data-project-note-input]");
    await input.waitFor();
    if (restart) {
      step = "验证重启后的项目便签";
      assert.equal(await input.inputValue(), noteText, "重启后未读到上次保存的项目便签");
      step = "保存验收截图";
      await page.screenshot({ path: path.join(artifacts, "desktop.png"), animations: "disabled", timeout: 10_000 });
    } else {
      step = "编辑并保存项目便签";
      await input.fill(noteText);
      await page.waitForFunction((expected) => Object.keys(localStorage).some((key) =>
        key.startsWith("t3code:sidebar:project-note:") &&
        localStorage.getItem(key)?.includes(expected)), noteText);
      await input.press("Escape");
    }
    assert.deepEqual(fs.readdirSync(env.T3CODE_HOME), [], "测试版写入了独立资料目录以外的 T3CODE_HOME");
  } catch (error) {
    failure = error;
    const message = String(error.message ?? error).split(/\r?\n/, 1)[0]
      .replace(/wss?:\/\/[^\s]+/g, "[调试连接]")
      .replaceAll(work, "[临时目录]");
    console.error(`${restart ? "重启" : "首次启动"}失败，步骤为「${step}」。${message}`);
    if (page) {
      await page.screenshot({ path: path.join(artifacts, "failure.png"), timeout: 8_000 }).catch(() => {});
    }
  } finally {
    try {
      await closeApplication(browser, run);
    } catch (error) {
      console.error("测试应用清理失败");
      if (!failure) throw error;
    }
  }
  if (failure) throw new Error(`跨平台启动验收未通过（${step}）`);
}

fs.mkdirSync(artifacts, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), "l4-desktop-smoke-"));
try {
  const env = makeEnvironment(work);
  await checkTerminal(work, env);
  const data = path.join(env.L4CODE_PROFILE_ROOT, "Data/userdata");
  fs.mkdirSync(data, { recursive: true });
  fs.copyFileSync(
    path.join(source, "scripts/fixtures/desktop-launch/statev2.sqlite"),
    path.join(data, "statev2.sqlite"),
    fs.constants.COPYFILE_EXCL,
  );
  await checkApplication(work, env, false);
  const settingsPath = path.join(data, "settings.json");
  const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(settings.threadTopicsEnabled, true);
  assert.equal(settings.autoUpdateThreadTitle, true);
  // 模拟 0.2.0 已开启主题、关闭自动标题的配置。旧版省略关闭的字段。
  delete settings.autoUpdateThreadTitle;
  fs.writeFileSync(settingsPath, JSON.stringify(settings));
  await checkApplication(work, env, true);
  const restored = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(restored.threadTopicsEnabled, true);
  assert.equal(restored.autoUpdateThreadTitle ?? false, false);
  console.log(`${DIY_APP_NAME} ${DIY_VERSION}（${platform}/${process.arch}）已打开旧会话，并在重启后恢复项目便签。`);
} finally {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
}
