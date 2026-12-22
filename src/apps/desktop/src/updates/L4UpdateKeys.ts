// oxlint-disable effecttsgo/node-builtin-import -- 使用 Node 内置 Ed25519 验证离线签名清单。
import * as NodeCrypto from "node:crypto";
import * as Schema from "effect/Schema";

export interface L4UpdatePublicKey {
  readonly id: string;
  readonly spkiDerBase64: string;
}

// 主备两把离线 Ed25519 公钥。对应私钥仅保存在维护者本机，不进入任何 Git 仓库或 CI。
export const L4_UPDATE_PUBLIC_KEYS: readonly L4UpdatePublicKey[] = [
  {
    id: "k1",
    spkiDerBase64: "MCowBQYDK2VwAyEAVzgc1ygEuNPv32zKA2419aweQJ2cPnuHFjhfGBjhUwU=",
  },
  {
    id: "k2",
    spkiDerBase64: "MCowBQYDK2VwAyEAEyDMujMn9oH4GUCge2rJ7qtvdlvt0mieSX7w7E5E6AU=",
  },
];

export interface L4SignedAsset {
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
  readonly url?: string;
}

export interface L4ReleaseManifest {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly tag: string;
  readonly minSelfUpdateFrom: string;
  readonly assets: Readonly<Record<string, L4SignedAsset>>;
}

const STABLE_VERSION_RE = /^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const MAX_ASSET_BYTES = 2 ** 31;

export class L4ManifestVerificationError extends Schema.TaggedError<L4ManifestVerificationError>()(
  "L4ManifestVerificationError",
  { reason: Schema.String },
) {
  override get message(): string {
    return this.reason;
  }
}

export const isL4ManifestVerificationError = Schema.is(L4ManifestVerificationError);

export function verifySignedL4Manifest(
  rawManifestBytes: Uint8Array,
  sigText: string,
  expectedVersion: string,
  keys: readonly L4UpdatePublicKey[] = L4_UPDATE_PUBLIC_KEYS,
): L4ReleaseManifest {
  let sigObj: unknown;
  try {
    sigObj = JSON.parse(sigText);
  } catch {
    throw new L4ManifestVerificationError({ reason: "Invalid manifest signature JSON" });
  }
  if (!sigObj || typeof sigObj !== "object") {
    throw new L4ManifestVerificationError({ reason: "Malformed manifest signature" });
  }
  const { schemaVersion, keyId, algorithm, signature } = sigObj as Record<string, unknown>;
  if (
    schemaVersion !== 1 ||
    algorithm !== "ed25519" ||
    typeof keyId !== "string" ||
    typeof signature !== "string" ||
    !signature
  ) {
    throw new L4ManifestVerificationError({ reason: "Unsupported manifest signature fields" });
  }

  const keyEntry = keys.find((entry) => entry.id === keyId);
  if (!keyEntry) {
    throw new L4ManifestVerificationError({ reason: `Unknown signing key: ${keyId}` });
  }

  let verified = false;
  try {
    const publicKey = NodeCrypto.createPublicKey({
      key: Buffer.from(keyEntry.spkiDerBase64, "base64"),
      format: "der",
      type: "spki",
    });
    const sigBytes = Buffer.from(signature, "base64");
    verified =
      sigBytes.byteLength === 64 &&
      NodeCrypto.verify(null, Buffer.from(rawManifestBytes), publicKey, sigBytes);
  } catch {
    verified = false;
  }
  if (!verified) {
    throw new L4ManifestVerificationError({ reason: "Ed25519 signature verification failed" });
  }

  let manifestObj: unknown;
  try {
    manifestObj = JSON.parse(Buffer.from(rawManifestBytes).toString("utf8"));
  } catch {
    throw new L4ManifestVerificationError({ reason: "Invalid release manifest JSON" });
  }
  if (!manifestObj || typeof manifestObj !== "object") {
    throw new L4ManifestVerificationError({ reason: "Malformed release manifest" });
  }
  const m = manifestObj as Record<string, unknown>;
  if (
    m.schemaVersion !== 1 ||
    typeof m.version !== "string" ||
    !STABLE_VERSION_RE.test(m.version) ||
    m.version !== expectedVersion ||
    m.tag !== `v${expectedVersion}` ||
    typeof m.minSelfUpdateFrom !== "string" ||
    !STABLE_VERSION_RE.test(m.minSelfUpdateFrom) ||
    !m.assets ||
    typeof m.assets !== "object" ||
    Array.isArray(m.assets) ||
    Object.keys(m.assets).length === 0
  ) {
    throw new L4ManifestVerificationError({
      reason: "Release manifest version or structure mismatch",
    });
  }

  const assetsOut: Record<string, L4SignedAsset> = {};
  for (const [assetKey, rawAsset] of Object.entries(m.assets as Record<string, unknown>)) {
    if (!rawAsset || typeof rawAsset !== "object") {
      throw new L4ManifestVerificationError({ reason: `Invalid asset entry: ${assetKey}` });
    }
    const a = rawAsset as Record<string, unknown>;
    if (
      typeof a.name !== "string" ||
      !/^L4-Code-[0-9A-Za-z._-]+$/.test(a.name) ||
      typeof a.size !== "number" ||
      !Number.isSafeInteger(a.size) ||
      a.size <= 0 ||
      a.size > MAX_ASSET_BYTES ||
      typeof a.sha256 !== "string" ||
      !SHA256_RE.test(a.sha256)
    ) {
      throw new L4ManifestVerificationError({ reason: `Invalid asset metadata: ${assetKey}` });
    }
    if (a.url !== undefined && (typeof a.url !== "string" || !/^https?:\/\//.test(a.url))) {
      throw new L4ManifestVerificationError({ reason: `Invalid asset url: ${assetKey}` });
    }
    assetsOut[assetKey] = {
      name: a.name,
      size: a.size,
      sha256: a.sha256,
      ...(typeof a.url === "string" ? { url: a.url } : {}),
    };
  }

  return {
    schemaVersion: 1,
    version: m.version,
    tag: m.tag,
    minSelfUpdateFrom: m.minSelfUpdateFrom,
    assets: assetsOut,
  };
}
