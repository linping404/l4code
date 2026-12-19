import * as NodeNet from "node:net";
import type { ProviderIpHost, ProviderIpReputation, ProviderIpTarget } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Schema from "effect/Schema";

const ipFastCheck = Schema.decodeUnknownOption(
  Schema.Struct({
    ok: Schema.Literal(true),
    data: Schema.Struct({
      ip: Schema.String,
      risk: Schema.Number,
      geo: Schema.optional(Schema.Struct({ country_code: Schema.optional(Schema.String) })),
    }),
  }),
);
const ipQuery = Schema.decodeUnknownOption(
  Schema.Struct({
    ip: Schema.String,
    risk: Schema.Struct({ risk_score: Schema.Number }),
    location: Schema.optional(Schema.Struct({ country_code: Schema.optional(Schema.String) })),
  }),
);
const ipsAl = Schema.decodeUnknownOption(
  Schema.Struct({
    ip: Schema.String,
    health: Schema.Struct({ score: Schema.Number }),
    location: Schema.optional(Schema.Struct({ country: Schema.optional(Schema.String) })),
  }),
);

// IPOK 无法评分时也可能返回兼容值 risk=0，不能将其当作满分。
const ipok = Schema.decodeUnknownOption(
  Schema.Struct({
    geo: Schema.Struct({ ip: Schema.String, countryCode: Schema.optional(Schema.String) }),
    risk: Schema.Number,
    riskAssessment: Schema.Struct({ scoreAvailable: Schema.Literal(true) }),
  }),
);

const sources = [
  {
    name: "IPfastcheck",
    url: "https://ipfastcheck.com/short/",
    read(body: unknown) {
      const result = ipFastCheck(body);
      if (result._tag === "None") return null;
      const { ip, geo, risk } = result.value.data;
      return { ip, country: geo?.country_code, score: 100 - risk };
    },
  },
  {
    name: "IPQuery",
    url: "https://api.ipquery.io/",
    read(body: unknown) {
      const result = ipQuery(body);
      if (result._tag === "None") return null;
      const { ip, location, risk } = result.value;
      return { ip, country: location?.country_code, score: 100 - risk.risk_score };
    },
  },
  {
    name: "ips.al",
    url: "https://ips.al/api/report/",
    read(body: unknown) {
      const result = ipsAl(body);
      if (result._tag === "None") return null;
      const { ip, location, health } = result.value;
      return { ip, country: location?.country, score: health.score };
    },
  },
  {
    name: "IPOK",
    url: "https://ipok.io/api/ip?ip=",
    read(body: unknown) {
      const result = ipok(body);
      if (result._tag === "None") return null;
      const { geo, risk } = result.value;
      return { ip: geo.ip, country: geo.countryCode, score: 100 - risk };
    },
  },
] as const;

function normalizeIp(ip: string) {
  if (NodeNet.isIP(ip) === 4) return ip;
  if (NodeNet.isIP(ip) !== 6 || ip.includes("%")) return null;
  return new URL(`https://[${ip}]/`).hostname.slice(1, -1);
}

function traceIp(body: string, host: string) {
  const lines = body.split(/\r?\n/);
  const hosts = lines.filter((line) => line.startsWith("h="));
  const ips = lines.filter((line) => line.startsWith("ip="));
  if (hosts.length !== 1 || hosts[0] !== `h=${host}` || ips.length !== 1) return null;
  return normalizeIp(ips[0]!.slice(3));
}

function maskAddress(ip: string) {
  if (ip.includes(":")) return ip.split(":").slice(0, 2).join(":") + ":…";
  const [first, second, , last] = ip.split(".");
  return `${first}.${second}.*.${last}`;
}

export async function checkIpReputation(
  target: ProviderIpTarget,
  signal: AbortSignal,
  request: typeof fetch,
): Promise<ProviderIpReputation | "mismatch" | null> {
  const get = async (url: string, isIpok = false) => {
    const response = await request(url, {
      ...(isIpok
        ? { headers: { "User-Agent": "L4-IP-Check/1.0", Accept: "application/json" } }
        : {}),
      signal: AbortSignal.any([signal, AbortSignal.timeout(isIpok ? 15000 : 8000)]),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return response.text();
  };

  const probe = async (host: ProviderIpHost) => {
    // VPN 可能在 TLS 握手时重置连接。只重试同一域名的连接重置，不重试拒绝或无效响应。
    for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
      try {
        const trace = await get(`https://${host}/cdn-cgi/trace`);
        return trace ? traceIp(trace, host) : null;
      } catch (error) {
        const cause = error instanceof Error ? error.cause : undefined;
        if (!(cause instanceof Error && "code" in cause && cause.code === "ECONNRESET"))
          return null;
      }
    }
    return null;
  };

  let ip: string | null;
  let reference: ProviderIpReputation["reference"];
  if (target === "gemini") {
    // 先比较完整地址，避免掩码隐藏差异。出口不一致时不向评分站发送任何地址。
    const [gpt, claude] = await Promise.all([probe("chatgpt.com"), probe("api.anthropic.com")]);
    if (signal.aborted) return null;
    if (gpt && claude && gpt !== claude) return "mismatch";
    ip = gpt ?? claude;
    reference = gpt && claude ? "both" : gpt ? "chatgpt.com" : "api.anthropic.com";
  } else {
    ip = await probe(target);
  }
  if (!ip || signal.aborted) return null;

  // 并行查询同一个完整地址，按固定站点顺序汇总，避免响应先后影响结果。
  const results = await Promise.all(
    sources.map(async (source) => {
      try {
        const isIpok = source.name === "IPOK";
        const body = await get(source.url + (isIpok ? encodeURIComponent(ip) : ip), isIpok);
        if (!body || signal.aborted) return null;
        const result = source.read(JSON.parse(body));
        if (!result || normalizeIp(result.ip) !== ip) return null;
        const { score, country } = result;
        if (!Number.isInteger(score) || score < 0 || score > 100) return null;
        return { name: source.name, score, country };
      } catch {
        // 超时或异常响应只影响当前站点，真实的零分仍然参与平均。
        return null;
      }
    }),
  );
  const valid = results.filter((result) => result !== null);
  if (signal.aborted || valid.length === 0) return null;
  const scores: Record<keyof ProviderIpReputation["scores"], number | null> = {
    IPfastcheck: null,
    IPQuery: null,
    "ips.al": null,
    IPOK: null,
  };
  for (const result of valid) scores[result.name] = result.score;
  return {
    ...(reference ? { reference } : {}),
    scores,
    address: maskAddress(ip),
    country: valid.find(({ country }) => country && /^[A-Z]{2}$/.test(country))?.country ?? null,
    score: valid.reduce((sum, result) => sum + result.score, 0) / valid.length,
    checkedAt: Clock.Clock.defaultValue().currentTimeMillisUnsafe(),
  };
}
