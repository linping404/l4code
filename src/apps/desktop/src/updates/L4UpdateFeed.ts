// oxlint-disable effecttsgo/node-builtin-import -- 流式下载、限长、校验和写盘；主进程联网通过 Electron net.request 走系统代理。
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { DIY_REPOSITORY, DIY_VERSION } from "@t3tools/shared/diyBranding";
import { compareSemverVersions } from "@t3tools/shared/semver";
import * as Electron from "electron";
import * as Schema from "effect/Schema";
import {
  isL4ManifestVerificationError,
  L4_UPDATE_PUBLIC_KEYS,
  type L4UpdatePublicKey,
  verifySignedL4Manifest,
} from "./L4UpdateKeys.ts";

export function l4Target(platform: string, arch: string, deb: boolean) {
  if (platform === "win32" && arch === "x64") {
    return { key: "windows-x64-zip", name: "windows-x64", format: "zip" } as const;
  }
  if (platform === "darwin" && (arch === "arm64" || arch === "x64")) {
    return { key: `macos-${arch}-dmg`, name: `macos-${arch}`, format: "dmg" } as const;
  }
  if (platform === "linux" && arch === "x64") {
    return deb
      ? ({ key: "linux-x64-deb", name: "linux-x64", format: "deb" } as const)
      : ({ key: "linux-x64-AppImage", name: "linux-x64", format: "AppImage" } as const);
  }
  return undefined;
}
export type L4Target = NonNullable<ReturnType<typeof l4Target>>;

export interface L4Offer {
  readonly name: string;
  readonly version: string;
  readonly size: number;
  readonly digest: string;
  readonly url: string;
  readonly selfUpdateAllowed: boolean;
}

export class IntegrityError extends Schema.TaggedError<IntegrityError>()("IntegrityError", {}) {}
const isTaggedIntegrityError = Schema.is(IntegrityError);
export const isIntegrityError = (error: unknown): boolean =>
  isTaggedIntegrityError(error) || isL4ManifestVerificationError(error);

export interface L4HttpRequest {
  readonly url: string;
  readonly method?: "GET" | "HEAD";
  readonly signal: AbortSignal;
  readonly maxBytes?: number;
  readonly onChunk?: (chunk: Uint8Array) => Promise<void> | void;
}

export interface L4HttpResponse {
  readonly status: number;
  readonly location: string | null;
  readonly contentLength: number | null;
  readonly body?: Uint8Array;
}

export interface L4HttpClient {
  readonly request: (req: L4HttpRequest) => Promise<L4HttpResponse>;
}

const DEFAULT_RELEASES = `${DIY_REPOSITORY}/releases/`;
const DEFAULT_TAG_PREFIX = `${DEFAULT_RELEASES}tag/v`;
const STABLE_VERSION_RE = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_SIG_BYTES = 4 * 1024;

export function l4Version(
  location: string | null,
  currentVersion: string = DIY_VERSION,
  tagPrefix: string = DEFAULT_TAG_PREFIX,
): string | undefined {
  if (!location?.startsWith(tagPrefix)) throw new Error("Invalid release location");
  const version = location.slice(tagPrefix.length);
  if (!STABLE_VERSION_RE.test(version)) {
    throw new Error("Invalid stable version");
  }
  return compareSemverVersions(version, currentVersion) > 0 ? version : undefined;
}

export function resolveFeedBase(feedOverride?: string): {
  readonly releasesBase: string;
  readonly tagPrefix: string;
  readonly isCustomFeed: boolean;
  readonly customOrigin: string | null;
} {
  const trimmed = feedOverride?.trim();
  if (!trimmed) {
    return {
      releasesBase: DEFAULT_RELEASES,
      tagPrefix: DEFAULT_TAG_PREFIX,
      isCustomFeed: false,
      customOrigin: null,
    };
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Invalid L4CODE_UPDATE_FEED protocol");
  }
  if (parsed.username || parsed.password) {
    throw new Error("L4CODE_UPDATE_FEED must not include credentials");
  }
  const normalized = trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  return {
    releasesBase: normalized,
    tagPrefix: `${normalized}tag/v`,
    isCustomFeed: true,
    customOrigin: parsed.origin,
  };
}

function headerFirst(headers: Record<string, string | string[]>, name: string): string | null {
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() !== target) continue;
    return Array.isArray(v) ? (v[0] ?? null) : v;
  }
  return null;
}

// 使用 Electron.net.request({ redirect: "manual" }) 走系统代理，同时可在 redirect 事件中读取 Location。
export function makeElectronNetHttpClient(): L4HttpClient {
  return {
    request({ url, method = "GET", signal, maxBytes, onChunk }) {
      return new Promise<L4HttpResponse>((resolve, reject) => {
        if (signal.aborted) {
          reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
          return;
        }
        const req = Electron.net.request({
          url,
          method,
          redirect: "manual",
          useSessionCookies: false,
          credentials: "omit",
          cache: "no-store",
        });
        let settled = false;
        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          fn();
        };
        const onAbort = () => {
          try {
            req.abort();
          } catch {
            // ignore
          }
          finish(() => reject(signal.reason ?? new DOMException("Aborted", "AbortError")));
        };
        signal.addEventListener("abort", onAbort, { once: true });

        req.on("redirect", (statusCode, _method, redirectUrl) => {
          try {
            req.abort();
          } catch {
            // ignore
          }
          finish(() =>
            resolve({
              status: statusCode,
              location: redirectUrl || null,
              contentLength: null,
            }),
          );
        });

        req.on("response", (response) => {
          const status = response.statusCode;
          const loc = headerFirst(response.headers, "location");
          const clRaw = headerFirst(response.headers, "content-length");
          const clNum = clRaw !== null ? Number(clRaw) : null;
          const contentLength =
            clNum !== null && Number.isSafeInteger(clNum) && clNum >= 0 ? clNum : null;

          if (status >= 300 && status < 400) {
            try {
              req.abort();
            } catch {
              // ignore
            }
            finish(() => resolve({ status, location: loc, contentLength }));
            return;
          }

          if (method === "HEAD") {
            try {
              req.abort();
            } catch {
              // ignore
            }
            finish(() => resolve({ status, location: loc, contentLength }));
            return;
          }

          const chunks: Buffer[] = [];
          let received = 0;
          let chain = Promise.resolve();

          response.on("data", (chunk: Buffer) => {
            if (settled) return;
            received += chunk.byteLength;
            if (maxBytes !== undefined && received > maxBytes) {
              try {
                req.abort();
              } catch {
                // ignore
              }
              finish(() => reject(new IntegrityError()));
              return;
            }
            if (onChunk) {
              const copy = Buffer.from(chunk);
              chain = chain
                .then(() => onChunk(copy))
                .catch((error) => {
                  try {
                    req.abort();
                  } catch {
                    // ignore
                  }
                  finish(() => reject(error));
                });
            } else {
              chunks.push(Buffer.from(chunk));
            }
          });

          response.on("end", () => {
            void chain.then(() => {
              finish(() =>
                resolve({
                  status,
                  location: loc,
                  contentLength,
                  ...(onChunk ? {} : { body: Buffer.concat(chunks) }),
                }),
              );
            });
          });

          response.on("error", (error: Error) => {
            finish(() => reject(error));
          });
        });

        req.on("error", (error: Error) => {
          finish(() => reject(error));
        });

        req.end();
      });
    },
  };
}

function validateRedirectUrl(location: string, isCustomFeed: boolean, customOrigin: string | null) {
  const parsed = new URL(location);
  if (parsed.username || parsed.password) {
    throw new Error("Redirect URL must not contain credentials");
  }
  if (isCustomFeed) {
    if (
      parsed.origin !== customOrigin &&
      parsed.origin !== "https://release-assets.githubusercontent.com" &&
      parsed.protocol !== "https:"
    ) {
      throw new Error("Unexpected custom feed redirect");
    }
    return parsed.toString();
  }
  if (parsed.origin !== "https://release-assets.githubusercontent.com") {
    throw new Error("Unexpected GitHub redirect");
  }
  return parsed.toString();
}

async function fetchWithSingleRedirect(
  http: L4HttpClient,
  url: string,
  signal: AbortSignal,
  options: {
    readonly isCustomFeed: boolean;
    readonly customOrigin: string | null;
    readonly maxBytes?: number;
    readonly onChunk?: (chunk: Uint8Array) => Promise<void> | void;
  },
): Promise<L4HttpResponse> {
  const first = await http.request({
    url,
    method: "GET",
    signal,
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
    ...(options.onChunk ? { onChunk: options.onChunk } : {}),
  });
  if (
    first.status !== 301 &&
    first.status !== 302 &&
    first.status !== 307 &&
    first.status !== 308
  ) {
    return first;
  }
  if (!first.location) {
    throw new Error("Missing redirect location");
  }
  const nextUrl = validateRedirectUrl(first.location, options.isCustomFeed, options.customOrigin);
  const second = await http.request({
    url: nextUrl,
    method: "GET",
    signal,
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
    ...(options.onChunk ? { onChunk: options.onChunk } : {}),
  });
  if (second.status >= 300 && second.status < 400) {
    throw new Error("Too many redirects");
  }
  return second;
}

export interface CheckL4ReleaseOptions {
  readonly target: L4Target;
  readonly signal: AbortSignal;
  readonly http: L4HttpClient;
  readonly currentVersion?: string;
  readonly feedOverride?: string;
  readonly publicKeys?: readonly L4UpdatePublicKey[];
}

export async function checkSignedL4Release(
  options: CheckL4ReleaseOptions,
): Promise<L4Offer | undefined> {
  const currentVersion = options.currentVersion ?? DIY_VERSION;
  const { releasesBase, tagPrefix, isCustomFeed, customOrigin } = resolveFeedBase(
    options.feedOverride,
  );
  const latestRes = await options.http.request({
    url: `${releasesBase}latest`,
    method: "GET",
    signal: options.signal,
    maxBytes: 1024,
  });
  if (latestRes.status !== 302 && latestRes.status !== 301) {
    throw new Error(`Release check failed (${latestRes.status})`);
  }
  const version = l4Version(latestRes.location, currentVersion, tagPrefix);
  if (!version) return undefined;

  const downloadBase = `${releasesBase}download/v${version}/`;
  const manifestName = `L4-Code-${version}-release.json`;
  const [manifestRes, sigRes] = await Promise.all([
    fetchWithSingleRedirect(options.http, `${downloadBase}${manifestName}`, options.signal, {
      isCustomFeed,
      customOrigin,
      maxBytes: MAX_MANIFEST_BYTES,
    }),
    fetchWithSingleRedirect(options.http, `${downloadBase}${manifestName}.sig`, options.signal, {
      isCustomFeed,
      customOrigin,
      maxBytes: MAX_SIG_BYTES,
    }),
  ]);
  if (manifestRes.status !== 200 || !manifestRes.body || sigRes.status !== 200 || !sigRes.body) {
    throw new Error("Signed release manifest missing");
  }
  const manifest = verifySignedL4Manifest(
    manifestRes.body,
    Buffer.from(sigRes.body).toString("utf8"),
    version,
    options.publicKeys ?? L4_UPDATE_PUBLIC_KEYS,
  );
  const asset = manifest.assets[options.target.key];
  if (!asset) {
    throw new Error(`No asset in manifest for ${options.target.key}`);
  }
  return {
    name: asset.name,
    version: manifest.version,
    size: asset.size,
    digest: asset.sha256,
    url: asset.url ?? `${downloadBase}${asset.name}`,
    selfUpdateAllowed: compareSemverVersions(currentVersion, manifest.minSelfUpdateFrom) >= 0,
  };
}

export async function downloadSignedL4Package(options: {
  readonly offer: L4Offer;
  readonly downloadsDir: string;
  readonly signal: AbortSignal;
  readonly http: L4HttpClient;
  readonly feedOverride?: string;
  readonly onProgress: (percent: number) => void;
}): Promise<string> {
  const { isCustomFeed, customOrigin } = resolveFeedBase(options.feedOverride);
  await NodeFSP.mkdir(options.downloadsDir, { recursive: true });
  const directory = await NodeFSP.mkdtemp(
    NodePath.join(options.downloadsDir, `L4-Code-${options.offer.version}-`),
  );
  const file = NodePath.join(directory, options.offer.name);
  const partial = `${file}.part`;
  const hash = NodeCrypto.createHash("sha256");
  let bytes = 0;
  let output: NodeFSP.FileHandle | undefined;
  try {
    output = await NodeFSP.open(partial, "wx", 0o600);
    const res = await fetchWithSingleRedirect(options.http, options.offer.url, options.signal, {
      isCustomFeed,
      customOrigin,
      maxBytes: options.offer.size,
      onChunk: async (chunk) => {
        options.signal.throwIfAborted();
        bytes += chunk.byteLength;
        if (bytes > options.offer.size) throw new IntegrityError();
        hash.update(chunk);
        await output!.writeFile(chunk);
        options.onProgress(Math.min(99, Math.floor((bytes * 100) / options.offer.size)));
      },
    });
    await output.close();
    output = undefined;
    options.signal.throwIfAborted();
    if (res.status !== 200) throw new Error(`Download failed (${res.status})`);
    if (bytes !== options.offer.size || hash.digest("hex") !== options.offer.digest) {
      throw new IntegrityError();
    }
    await NodeFSP.rename(partial, file);
    return file;
  } catch (error) {
    if (output) {
      await output.close().catch(() => undefined);
    }
    await NodeFSP.rm(partial, { force: true }).catch(() => undefined);
    await NodeFSP.rmdir(directory).catch(() => undefined);
    throw error;
  }
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = NodeCrypto.createHash("sha256");
  const handle = await NodeFSP.open(filePath, "r");
  try {
    const buf = Buffer.allocUnsafe(256 * 1024);
    while (true) {
      const { bytesRead } = await handle.read(buf, 0, buf.length, null);
      if (bytesRead === 0) break;
      hash.update(buf.subarray(0, bytesRead));
    }
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}
