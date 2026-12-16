// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-fetch -- 用 Node 流在单次下载中同时限长、校验和写盘，手动验证 GitHub 的重定向。
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import type { L4UpdateRequest, L4UpdateState } from "@t3tools/contracts";
import { DIY_REPOSITORY, DIY_VERSION } from "@t3tools/shared/diyBranding";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Schema from "effect/Schema";

export function l4Target(platform: string, arch: string, deb: boolean) {
  if (platform === "win32" && arch === "x64")
    return { name: "windows-x64", format: "zip" } as const;
  if (platform === "darwin" && (arch === "arm64" || arch === "x64")) {
    return { name: "macos-" + arch, format: "dmg" } as const;
  }
  if (platform === "linux" && arch === "x64") {
    return { name: "linux-x64", format: deb ? ("deb" as const) : ("AppImage" as const) };
  }
  return undefined;
}
type Target = NonNullable<ReturnType<typeof l4Target>>;

const releases = DIY_REPOSITORY + "/releases/";
const tagPrefix = releases + "tag/v";

export function l4Version(location: string | null) {
  if (!location?.startsWith(tagPrefix)) throw new Error("Invalid release location");
  const version = location.slice(tagPrefix.length);
  if (!/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version)) {
    throw new Error("Invalid stable version");
  }
  return compareSemverVersions(version, DIY_VERSION) > 0 ? version : undefined;
}

interface Offer {
  name: string;
  version: string;
  size: number;
  digest: string;
}

class IntegrityError extends Schema.TaggedError<IntegrityError>()("IntegrityError", {}) {}
const isIntegrityError = Schema.is(IntegrityError);

async function fetchAsset(url: string, signal: AbortSignal, method = "GET") {
  const options = { method, signal, redirect: "manual", credentials: "omit" } as const;
  const response = await fetch(url, options);
  if (response.status !== 302) return response;
  const location = new URL(response.headers.get("location") ?? "");
  if (
    location.origin !== "https://release-assets.githubusercontent.com" ||
    location.username ||
    location.password
  ) {
    throw new Error("Unexpected GitHub redirect");
  }
  return fetch(location, { ...options, redirect: "error" });
}

const packageUrl = (version: string, name: string) =>
  releases + "download/v" + version + "/" + name;

// latest 只用于确定正式标签。后续请求固定到该标签，避免发布切换时混用两个版本。
async function checkRelease(target: Target, signal: AbortSignal): Promise<Offer | undefined> {
  const response = await fetch(releases + "latest", {
    credentials: "omit",
    redirect: "manual",
    cache: "no-store",
    signal,
  });
  if (response.status !== 302) throw new Error("Release check failed");
  const version = l4Version(response.headers.get("location"));
  if (!version) return undefined;
  const name = "L4-Code-" + version + "-" + target.name + "." + target.format;
  const url = packageUrl(version, name);
  const [head, checksum] = await Promise.all([
    fetchAsset(url, signal, "HEAD"),
    fetchAsset(url + ".sha256", signal),
  ]);
  const size = Number(head.headers.get("content-length"));
  if (
    head.status !== 200 ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > 2 ** 31 ||
    checksum.status !== 200 ||
    Number(checksum.headers.get("content-length")) > 256
  ) {
    throw new Error("Missing or invalid package");
  }
  const sum = (await checksum.text()).trim();
  const digest = sum.slice(0, 64);
  if (!/^[a-f0-9]{64}$/.test(digest) || sum !== digest + "  " + name) throw new IntegrityError();
  return { name, version, size, digest };
}

export async function saveL4Package(
  response: Response,
  offer: Offer,
  downloads: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  if (response.status !== 200 || !response.body) throw new Error("Download failed");
  await NodeFSP.mkdir(downloads, { recursive: true });
  const directory = await NodeFSP.mkdtemp(
    NodePath.join(downloads, "L4-Code-" + offer.version + "-"),
  );
  const file = NodePath.join(directory, offer.name);
  const partial = file + ".part";
  try {
    const hash = NodeCrypto.createHash("sha256");
    let bytes = 0;
    const output = await NodeFSP.open(partial, "wx", 0o600);
    try {
      for await (const chunk of response.body) {
        signal.throwIfAborted();
        bytes += chunk.byteLength;
        if (bytes > offer.size) throw new IntegrityError();
        hash.update(chunk);
        await output.writeFile(chunk);
        progress(Math.min(99, Math.floor((bytes * 100) / offer.size)));
      }
    } finally {
      await output.close();
    }
    signal.throwIfAborted();
    if (bytes !== offer.size || hash.digest("hex") !== offer.digest) throw new IntegrityError();
    await NodeFSP.rename(partial, file);
    return file;
  } catch (error) {
    await NodeFSP.rm(partial, { force: true });
    await NodeFSP.rmdir(directory);
    throw error;
  }
}

interface Host {
  downloads: () => string;
  reveal: (file: string) => void;
  open: (file: string) => Promise<string>;
}

async function openPackage(file: string, offer: Offer, target: Target, host: Host) {
  // 下载和确认之间，用户可能移动或替换了文件。
  const hash = NodeCrypto.createHash("sha256");
  for await (const chunk of NodeFS.createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== offer.digest) throw new IntegrityError();
  if (target.format === "zip") {
    const folder = await NodeFSP.mkdtemp(NodePath.join(NodePath.dirname(file), "Windows-"));
    const root = process.env.SystemRoot;
    if (!root) throw new Error("Missing SystemRoot");
    await NodeUtil.promisify(NodeChildProcess.execFile)(
      NodePath.join(root, "System32", "tar.exe"),
      ["-xf", file, "-C", folder],
      {
        windowsHide: true,
        timeout: 180_000,
      },
    );
    const exe = NodePath.join(folder, "L4 Code", "L4 Code.exe");
    if (!(await NodeFSP.stat(exe)).isFile()) throw new IntegrityError();
    host.reveal(exe);
    return exe;
  } else if (target.format === "AppImage") {
    await NodeFSP.chmod(file, 0o700);
    host.reveal(file);
  } else if (await host.open(file)) {
    host.reveal(file);
    throw new Error("Could not open installer");
  }
}

// 由主进程持有候选包和文件路径，多个窗口共享同一次下载。渲染进程只能确认已展示的版本。
export function makeL4Updater(target: Target | undefined, host: Host) {
  let state: L4UpdateState = {
    status: "idle",
    format: target?.format ?? "",
    version: "",
    percent: 0,
    error: "",
  };
  let offer: Offer | undefined;
  let file: string | undefined;
  let controller: AbortController | undefined;
  let opening = false;
  let extracted: string | undefined;
  const change = (patch: Partial<L4UpdateState>) => (state = { ...state, ...patch });
  const fail = (error: L4UpdateState["error"]) => change({ status: "error", error });

  return async ({ action, version }: L4UpdateRequest): Promise<L4UpdateState> => {
    if (!target) return fail("unsupported");
    if (action === "status" || opening) return state;
    if (controller) {
      if (action === "cancel") controller.abort();
      return state;
    }
    if (action === "check") {
      change({ status: "checking", version: "", percent: 0, error: "" });
      offer = undefined;
      file = undefined;
      extracted = undefined;
      controller = new AbortController();
      const signal = controller.signal;
      void checkRelease(target, AbortSignal.any([signal, AbortSignal.timeout(25_000)]))
        .then((result) => {
          signal.throwIfAborted();
          offer = result;
          change({
            status: offer ? "available" : "current",
            version: offer?.version ?? DIY_VERSION,
          });
        })
        .catch(() => (signal.aborted ? change({ status: "idle" }) : fail("check")))
        .finally(() => {
          controller = undefined;
        });
    } else if (
      offer &&
      offer.version === version &&
      action === "download" &&
      state.status === "available"
    ) {
      const selected = offer;
      change({ status: "downloading", percent: 0 });
      controller = new AbortController();
      const cancel = controller.signal;
      const signal = AbortSignal.any([cancel, AbortSignal.timeout(30 * 60_000)]);
      void fetchAsset(packageUrl(selected.version, selected.name), signal)
        .then((response) =>
          saveL4Package(response, selected, host.downloads(), signal, (percent) => {
            if (percent !== state.percent) change({ percent });
          }),
        )
        .then((saved) => {
          file = saved;
          change({ status: "ready", percent: 100 });
        })
        .catch((error) =>
          cancel.aborted
            ? change({ status: "available", percent: 0 })
            : fail(isIntegrityError(error) ? "verify" : "download"),
        )
        .finally(() => {
          controller = undefined;
        });
    } else if (
      action === "open" &&
      state.status === "ready" &&
      file &&
      offer &&
      offer.version === version
    ) {
      opening = true;
      try {
        if (extracted) host.reveal(extracted);
        else extracted = await openPackage(file, offer, target, host);
      } catch (error) {
        fail(isIntegrityError(error) ? "verify" : "open");
      } finally {
        opening = false;
      }
    }
    return state;
  };
}
