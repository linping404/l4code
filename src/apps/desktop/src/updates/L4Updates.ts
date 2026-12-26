// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-timers -- L4 Code 应用内更新状态机、后台定时检查、持久化与一键升级编排。
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type {
  L4UpdateMode,
  L4UpdateModeReason,
  L4UpdateRequest,
  L4UpdateState,
} from "@t3tools/contracts/ipc";
import { DIY_VERSION } from "@t3tools/shared/diyBranding";
import { compareSemverVersions } from "@t3tools/shared/semver";
import type { L4InstallDecision } from "./L4InstallMode.ts";
import {
  commitL4Update,
  type L4ApplyHost,
  openManualL4Package,
  type StagedL4Update,
  stageL4Update,
} from "./L4UpdateApply.ts";
import { l4UpdateResultPath } from "./L4UpdateBoot.ts";
import {
  checkSignedL4Release,
  downloadSignedL4Package,
  isIntegrityError,
  type L4HttpClient,
  type L4Offer,
  type L4Target,
  l4Target,
  l4Version,
  makeElectronNetHttpClient,
} from "./L4UpdateFeed.ts";
import type { L4UpdatePublicKey } from "./L4UpdateKeys.ts";

export { l4Target, l4Version };
export type { L4Offer, L4Target };

const STARTUP_CHECK_DELAY_MS = 60_000;
const CHECK_INTERVAL_MS = 6 * 3_600_000;
const RETRY_AFTER_ERROR_MS = 3_600_000;
const DEFAULT_SNOOZE_MS = 24 * 3_600_000;

interface PersistedL4UpdatePrefs {
  readonly autoCheckOff: boolean;
  readonly dismissedVersion: string;
  readonly snoozeUntil: number;
  readonly lastCheckedAt: number;
  readonly lastCheckFailed: boolean;
}

const DEFAULT_PREFS: PersistedL4UpdatePrefs = {
  autoCheckOff: false,
  dismissedVersion: "",
  snoozeUntil: 0,
  lastCheckedAt: 0,
  lastCheckFailed: false,
};

interface UpdateResultFile {
  readonly status?: string;
  readonly installPath?: string;
  readonly fromVersion?: string;
  readonly toVersion?: string;
  readonly detail?: string;
  readonly lockers?: readonly string[];
}

export interface L4UpdaterHost {
  readonly platform: string;
  readonly arch: string;
  readonly resourcesPath: string;
  readonly stateDir: string;
  readonly currentVersion?: string;
  readonly feedOverride?: string;
  readonly disableAutoCheck?: boolean;
  readonly publicKeys?: readonly L4UpdatePublicKey[];
  readonly http?: L4HttpClient;
  readonly now?: () => number;
  readonly startupDelayMs?: number;
  readonly downloads: () => string;
  readonly reveal: (file: string) => void;
  readonly open: (file: string) => Promise<string>;
  readonly quit: () => void;
  readonly relaunch: () => void;
  readonly relaunchAppImage: (appImagePath: string) => void;
  readonly moveToApplications?: () => Promise<boolean>;
  readonly isQuitting?: () => boolean;
  readonly broadcast?: (state: L4UpdateState) => void;
  readonly detectInstallDecision: () => Promise<L4InstallDecision>;
  readonly stageUpdate?: typeof stageL4Update;
  readonly commitUpdate?: typeof commitL4Update;
  readonly openManual?: typeof openManualL4Package;
}

export interface L4UpdaterController {
  readonly handle: (request: L4UpdateRequest) => Promise<L4UpdateState>;
  readonly start: () => Promise<void>;
  readonly onResume: () => void;
  readonly beforeQuit: () => void;
  readonly dispose: () => void;
}

function normalizeInstallPath(p: string, platform: string): string {
  const resolved = NodePath.resolve(p).replace(/[\\/]+$/, "");
  return platform === "win32" ? resolved.toLowerCase() : resolved;
}

function readPrefs(stateDir: string): PersistedL4UpdatePrefs {
  const file = NodePath.join(stateDir, "l4-updates.json");
  try {
    const raw = JSON.parse(NodeFS.readFileSync(file, "utf8")) as Record<string, unknown>;
    return {
      autoCheckOff: raw.autoCheckOff === true,
      dismissedVersion: typeof raw.dismissedVersion === "string" ? raw.dismissedVersion : "",
      snoozeUntil:
        typeof raw.snoozeUntil === "number" && Number.isFinite(raw.snoozeUntil)
          ? raw.snoozeUntil
          : 0,
      lastCheckedAt:
        typeof raw.lastCheckedAt === "number" && Number.isFinite(raw.lastCheckedAt)
          ? raw.lastCheckedAt
          : 0,
      lastCheckFailed: raw.lastCheckFailed === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

async function writePrefs(stateDir: string, prefs: PersistedL4UpdatePrefs): Promise<void> {
  const file = NodePath.join(stateDir, "l4-updates.json");
  const tmp = `${file}.tmp`;
  try {
    await NodeFSP.mkdir(stateDir, { recursive: true });
    await NodeFSP.writeFile(tmp, `${JSON.stringify(prefs, null, 2)}\n`, "utf8");
    await NodeFSP.rename(tmp, file);
  } catch {
    await NodeFSP.rm(tmp, { force: true }).catch(() => undefined);
  }
}

function computeNextDueMs(prefs: PersistedL4UpdatePrefs, now: number): number {
  if (!prefs.lastCheckedAt || prefs.lastCheckedAt > now) return 0;
  const interval = prefs.lastCheckFailed ? RETRY_AFTER_ERROR_MS : CHECK_INTERVAL_MS;
  return Math.max(0, prefs.lastCheckedAt + interval - now);
}

export function makeL4UpdaterController(
  target: L4Target | undefined,
  host: L4UpdaterHost,
): L4UpdaterController {
  const currentVersion = host.currentVersion ?? DIY_VERSION;
  const nowFn = host.now ?? Date.now;
  const http = host.http ?? makeElectronNetHttpClient();
  const stageFn = host.stageUpdate ?? stageL4Update;
  const commitFn = host.commitUpdate ?? commitL4Update;
  const openManualFn = host.openManual ?? openManualL4Package;

  let prefs: PersistedL4UpdatePrefs = readPrefs(host.stateDir);
  let decision: L4InstallDecision = {
    mode: target ? "manual" : "unsupported",
    modeReason: target ? "" : "unsupported-platform",
    canMoveToApplications: false,
    installPath: "",
    manifestFiles: [],
  };
  let decisionLoaded = false;

  let state: L4UpdateState = {
    status: "idle",
    version: "",
    format: target?.format ?? "",
    percent: 0,
    error: "",
    mode: decision.mode,
    modeReason: decision.modeReason,
    autoCheck: !prefs.autoCheckOff,
    dismissedVersion: prefs.dismissedVersion,
    snoozeUntil: prefs.snoozeUntil,
    canMoveToApplications: false,
    detail: "",
  };

  let offer: L4Offer | undefined;
  let downloadedFile: string | undefined;
  let staged: StagedL4Update | undefined;
  let extractedManual: string | undefined;
  let checkController: AbortController | undefined;
  let workController: AbortController | undefined;
  let busyCommitOrOpen = false;
  let quitting = false;
  let scheduleTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const isQuittingNow = () => quitting || (host.isQuitting?.() ?? false);

  const emit = () => {
    if (!disposed) host.broadcast?.(state);
  };

  const change = (patch: Partial<L4UpdateState>) => {
    state = { ...state, ...patch };
    emit();
    return state;
  };

  const fail = (error: L4UpdateState["error"], detail = "") =>
    change({ status: "error", error, detail });

  let prefsWriteChain = Promise.resolve();
  const savePrefs = (patch: Partial<PersistedL4UpdatePrefs>): Promise<void> => {
    prefs = { ...prefs, ...patch };
    const snapshot = prefs;
    prefsWriteChain = prefsWriteChain.then(() => writePrefs(host.stateDir, snapshot));
    change({
      autoCheck: !prefs.autoCheckOff,
      dismissedVersion: prefs.dismissedVersion,
      snoozeUntil: prefs.snoozeUntil,
    });
    return prefsWriteChain;
  };

  const cleanupStaged = async () => {
    const prev = staged;
    staged = undefined;
    if (!prev) return;
    for (const p of prev.cleanupPaths) {
      await NodeFSP.rm(p, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  const consumePostUpdateResult = async () => {
    if (!decision.installPath) return;
    const resPath = l4UpdateResultPath(host.stateDir);
    let parsed: UpdateResultFile;
    try {
      parsed = JSON.parse(await NodeFSP.readFile(resPath, "utf8")) as UpdateResultFile;
    } catch {
      return;
    }
    if (
      !parsed.installPath ||
      normalizeInstallPath(parsed.installPath, host.platform) !==
        normalizeInstallPath(decision.installPath, host.platform)
    ) {
      // Windows 公开版与开发版共用资料目录：忽略不匹配当前安装路径的记录，不误删。
      return;
    }
    await NodeFSP.rm(resPath, { force: true }).catch(() => undefined);
    // 清理启动确认标记文件。
    try {
      const entries = await NodeFSP.readdir(host.stateDir);
      for (const entry of entries) {
        if (entry.startsWith("l4-update-launched-") && entry.endsWith(".txt")) {
          await NodeFSP.rm(NodePath.join(host.stateDir, entry), { force: true }).catch(
            () => undefined,
          );
        }
      }
    } catch {
      // ignore
    }

    if (
      parsed.status === "locked" &&
      parsed.fromVersion === currentVersion &&
      typeof parsed.toVersion === "string"
    ) {
      const lockers = Array.isArray(parsed.lockers) ? parsed.lockers.join(", ") : "";
      change({
        status: "error",
        version: parsed.toVersion,
        error: "locked",
        detail: lockers || parsed.detail || "",
      });
    } else if (
      parsed.status === "rolled-back" &&
      parsed.fromVersion === currentVersion &&
      typeof parsed.toVersion === "string"
    ) {
      change({
        status: "error",
        version: parsed.toVersion,
        error: "rolled-back",
        detail: parsed.detail || "",
      });
    }
  };

  const ensureDecision = async () => {
    if (decisionLoaded) return;
    decisionLoaded = true;
    try {
      decision = await host.detectInstallDecision();
    } catch {
      decision = {
        mode: target ? "manual" : "unsupported",
        modeReason: target ? "missing-manifest" : "unsupported-platform",
        canMoveToApplications: false,
        installPath: "",
        manifestFiles: [],
      };
    }
    const mode: L4UpdateMode = decision.mode;
    const modeReason: L4UpdateModeReason = decision.modeReason;
    state = {
      ...state,
      mode,
      modeReason,
      canMoveToApplications: decision.canMoveToApplications,
    };
    await consumePostUpdateResult();
    emit();
  };

  const clearTimer = () => {
    if (scheduleTimer !== undefined) {
      clearTimeout(scheduleTimer);
      scheduleTimer = undefined;
    }
  };

  const canAutoCheck = () =>
    !disposed &&
    !isQuittingNow() &&
    !host.disableAutoCheck &&
    !prefs.autoCheckOff &&
    decision.mode !== "dev" &&
    decision.mode !== "unsupported" &&
    Boolean(target);

  const scheduleNextBackgroundCheck = (initialStartup: boolean) => {
    clearTimer();
    if (!canAutoCheck()) return;
    const due = computeNextDueMs(prefs, nowFn());
    const startupMin = host.startupDelayMs ?? STARTUP_CHECK_DELAY_MS;
    const delay = initialStartup ? Math.max(startupMin, due) : Math.max(1_000, due);
    scheduleTimer = setTimeout(() => {
      scheduleTimer = undefined;
      void runCheck("background");
    }, delay);
  };

  const runCheck = async (source: "manual" | "background"): Promise<L4UpdateState> => {
    if (!target) return fail("unsupported");
    if (isQuittingNow() || busyCommitOrOpen) return state;

    if (source === "background") {
      // 后台检查绝不打断或清空正在下载/准备/已暂存/已就绪的更新。
      if (
        checkController ||
        workController ||
        (state.status !== "idle" && state.status !== "current" && state.status !== "available")
      ) {
        scheduleNextBackgroundCheck(false);
        return state;
      }
    } else {
      if (checkController || workController) return state;
      await cleanupStaged();
      offer = undefined;
      downloadedFile = undefined;
      extractedManual = undefined;
      change({ status: "checking", version: "", percent: 0, error: "", detail: "" });
    }

    const controller = new AbortController();
    checkController = controller;
    const signal = controller.signal;
    const timeoutSignal = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);

    const finish = checkSignedL4Release({
      target,
      signal: timeoutSignal,
      http,
      currentVersion,
      ...(host.feedOverride !== undefined ? { feedOverride: host.feedOverride } : {}),
      ...(host.publicKeys !== undefined ? { publicKeys: host.publicKeys } : {}),
    })
      .then((result) => {
        signal.throwIfAborted();
        if (isQuittingNow()) return;
        savePrefs({ lastCheckedAt: nowFn(), lastCheckFailed: false });
        if (source === "background") {
          // 后台检查如果发现同一版本，保持现有状态；发现更新版本才刷新。
          if (!result) {
            if (state.status === "idle") {
              change({ status: "current", version: currentVersion, error: "", detail: "" });
            }
            return;
          }
          if (offer && offer.version === result.version && state.status === "available") {
            return;
          }
          if (
            offer &&
            compareSemverVersions(result.version, offer.version) <= 0 &&
            state.status !== "idle" &&
            state.status !== "current"
          ) {
            return;
          }
          offer = result;
          change({
            status: "available",
            version: result.version,
            percent: 0,
            error: "",
            detail: "",
          });
          return;
        }
        offer = result;
        change({
          status: offer ? "available" : "current",
          version: offer?.version ?? currentVersion,
          error: "",
          detail: "",
        });
      })
      .catch((error) => {
        if (signal.aborted) {
          if (source === "manual") change({ status: "idle", error: "", detail: "" });
          return;
        }
        savePrefs({ lastCheckedAt: nowFn(), lastCheckFailed: true });
        if (source === "background") {
          // 后台检查失败静默保留已知状态。
          return;
        }
        fail(isIntegrityError(error) ? "verify" : "check");
      })
      .finally(() => {
        if (checkController === controller) checkController = undefined;
        scheduleNextBackgroundCheck(false);
      });

    if (source === "background") {
      await finish;
    } else {
      void finish;
    }
    return state;
  };

  const makeApplyHost = (): L4ApplyHost => ({
    platform: host.platform,
    arch: host.arch,
    resourcesPath: host.resourcesPath,
    stateDir: host.stateDir,
    currentVersion,
    installPath: decision.installPath,
    oldManifestFiles: decision.manifestFiles,
    reveal: host.reveal,
    open: host.open,
    quit: host.quit,
    relaunch: host.relaunch,
    relaunchAppImage: host.relaunchAppImage,
  });

  const startDownloadOrInstall = (autoStage: boolean, version: string) => {
    if (!target || !offer || offer.version !== version) return state;
    if (workController || busyCommitOrOpen || isQuittingNow()) return state;
    // 取消可能正在进行的后台检查，不让后台检查阻挡用户主动点击更新。
    if (checkController) {
      checkController.abort();
      checkController = undefined;
    }
    const selected = offer;
    const useSelfStage = autoStage && decision.mode === "self" && selected.selfUpdateAllowed;
    const controller = new AbortController();
    workController = controller;
    const cancel = controller.signal;
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(30 * 60_000)]);

    const runDownload = async (): Promise<string> => {
      if (downloadedFile && NodeFS.existsSync(downloadedFile)) {
        return downloadedFile;
      }
      change({
        status: "downloading",
        version: selected.version,
        percent: 0,
        error: "",
        detail: "",
      });
      const downloadTargetDir = useSelfStage
        ? NodePath.join(host.stateDir, "l4-update-cache")
        : host.downloads();
      const saved = await downloadSignedL4Package({
        offer: selected,
        downloadsDir: downloadTargetDir,
        signal,
        http,
        ...(host.feedOverride !== undefined ? { feedOverride: host.feedOverride } : {}),
        onProgress: (percent) => {
          if (percent !== state.percent) change({ percent });
        },
      });
      downloadedFile = saved;
      return saved;
    };

    void runDownload()
      .then(async (saved) => {
        cancel.throwIfAborted();
        if (!useSelfStage) {
          change({
            status: "ready",
            version: selected.version,
            percent: 100,
            error: "",
            detail: "",
          });
          return;
        }
        change({
          status: "preparing",
          version: selected.version,
          percent: 100,
          error: "",
          detail: "",
        });
        await cleanupStaged();
        const nextStaged = await stageFn(saved, selected, target, makeApplyHost());
        cancel.throwIfAborted();
        staged = nextStaged;
        // 自更新完成暂存后清理缓存压缩包，避免反复更新堆积磁盘空间。
        if (nextStaged.stagedPath !== saved) {
          await NodeFSP.rm(NodePath.dirname(saved), { recursive: true, force: true }).catch(
            () => undefined,
          );
          downloadedFile = undefined;
        }
        change({
          status: "staged",
          version: selected.version,
          percent: 100,
          error: "",
          detail: "",
        });
      })
      .catch(async (error) => {
        if (cancel.aborted) {
          await cleanupStaged();
          change({
            status: offer ? "available" : "idle",
            version: offer?.version ?? "",
            percent: 0,
            error: "",
            detail: "",
          });
          return;
        }
        if (isIntegrityError(error)) {
          fail("verify", error instanceof Error ? error.message : "");
        } else if (state.status === "preparing") {
          fail("prepare", error instanceof Error ? error.message : "");
        } else {
          fail("download", error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (workController === controller) workController = undefined;
      });

    return state;
  };

  const handle = async (request: L4UpdateRequest): Promise<L4UpdateState> => {
    await ensureDecision();
    if (!target) return fail("unsupported");
    if (request.action === "status") return state;
    if (isQuittingNow()) return state;

    if (request.action === "setAutoCheck") {
      const enabled = request.enabled ?? true;
      await savePrefs({ autoCheckOff: !enabled });
      if (enabled) scheduleNextBackgroundCheck(false);
      else clearTimer();
      return state;
    }

    if (request.action === "dismiss") {
      const ver = request.version || state.version;
      if (ver) await savePrefs({ dismissedVersion: ver, snoozeUntil: 0 });
      return state;
    }

    if (request.action === "snooze") {
      const ver = request.version || state.version;
      const ms =
        typeof request.snoozeMs === "number" && request.snoozeMs > 0
          ? request.snoozeMs
          : DEFAULT_SNOOZE_MS;
      if (ver) await savePrefs({ dismissedVersion: ver, snoozeUntil: nowFn() + ms });
      return state;
    }

    if (request.action === "clearNotice") {
      await savePrefs({ dismissedVersion: "", snoozeUntil: 0 });
      return state;
    }

    if (request.action === "moveToApplications") {
      if (decision.canMoveToApplications && host.moveToApplications) {
        await host.moveToApplications().catch(() => false);
      }
      return state;
    }

    if (request.action === "cancel") {
      if (workController) {
        workController.abort();
        return state;
      }
      if (checkController) {
        checkController.abort();
        return state;
      }
      if (state.status === "staged") {
        await cleanupStaged();
        return change({
          status: offer ? "available" : "idle",
          version: offer?.version ?? "",
          percent: 0,
          error: "",
          detail: "",
        });
      }
      return state;
    }

    if (busyCommitOrOpen) return state;

    if (request.action === "check") {
      return runCheck("manual");
    }

    if (request.action === "download") {
      if (
        offer &&
        request.version === offer.version &&
        (state.status === "available" || state.status === "error")
      ) {
        return startDownloadOrInstall(false, request.version);
      }
      return state;
    }

    if (request.action === "install") {
      if (decision.mode === "dev") return state;
      if (
        offer &&
        request.version === offer.version &&
        (state.status === "available" || state.status === "ready" || state.status === "error")
      ) {
        return startDownloadOrInstall(true, request.version);
      }
      return state;
    }

    if (request.action === "commit") {
      if (
        decision.mode !== "self" ||
        state.status !== "staged" ||
        !staged ||
        !offer ||
        request.version !== offer.version
      ) {
        return state;
      }
      busyCommitOrOpen = true;
      change({ status: "restarting", error: "", detail: "" });
      try {
        const result = await commitFn(staged, makeApplyHost());
        if (result.outcome === "auth-cancelled") {
          change({ status: "staged", error: "auth-cancelled", detail: "" });
        }
      } catch (error) {
        change({
          status: "staged",
          error: isIntegrityError(error) ? "verify" : "prepare",
          detail: error instanceof Error ? error.message : "",
        });
      } finally {
        busyCommitOrOpen = false;
      }
      return state;
    }

    if (
      request.action === "open" &&
      (state.status === "ready" || (state.status === "staged" && decision.mode !== "self")) &&
      downloadedFile &&
      offer &&
      offer.version === request.version
    ) {
      busyCommitOrOpen = true;
      try {
        if (extractedManual) {
          host.reveal(extractedManual);
        } else {
          extractedManual = await openManualFn(downloadedFile, offer, target, {
            reveal: host.reveal,
            open: host.open,
          });
        }
      } catch (error) {
        fail(isIntegrityError(error) ? "verify" : "open");
      } finally {
        busyCommitOrOpen = false;
      }
    }

    return state;
  };

  return {
    handle,
    start: async () => {
      await ensureDecision();
      scheduleNextBackgroundCheck(true);
    },
    onResume: () => {
      if (!canAutoCheck()) return;
      if (computeNextDueMs(prefs, nowFn()) === 0) {
        void runCheck("background");
      }
    },
    beforeQuit: () => {
      quitting = true;
      clearTimer();
      checkController?.abort();
      workController?.abort();
    },
    dispose: () => {
      disposed = true;
      clearTimer();
      checkController?.abort();
      workController?.abort();
    },
  };
}
