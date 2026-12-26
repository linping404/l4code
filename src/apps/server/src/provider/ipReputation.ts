import * as NodeNet from "node:net";
import type {
  ProviderIpDetail,
  ProviderIpHost,
  ProviderIpReputation,
  ProviderIpTarget,
} from "@t3tools/contracts/server";
import * as Clock from "effect/Clock";
import * as Schema from "effect/Schema";

const scoreLifetime = 2 * 60 * 60 * 1000;
type Signal = ProviderIpDetail["signals"][number];
type SiteScore = { detail: ProviderIpDetail; score: number; country: string | undefined };
// 每个提供商实例仅保留最近一个出口的有效结果，不持久化完整地址。
export interface IpScoreCache {
  entry?: { ip: string; results: SiteScore[]; retryAt: Map<ProviderIpDetail["source"], number> };
  generation?: number;
}

const flags = Schema.Struct({
  hosting: Schema.optional(Schema.Boolean),
  proxy: Schema.optional(Schema.Boolean),
  vpn: Schema.optional(Schema.Boolean),
  tor: Schema.optional(Schema.Boolean),
  abuse: Schema.optional(Schema.Boolean),
  abuser: Schema.optional(Schema.Boolean),
});
function indicators(values?: typeof flags.Type): Signal[] {
  const signals: Signal[] = [];
  if (values?.hosting) signals.push("hosting");
  if (values?.proxy) signals.push("proxy");
  if (values?.vpn) signals.push("vpn");
  if (values?.tor) signals.push("tor");
  if (values?.abuse || values?.abuser) signals.push("abuse");
  return signals;
}

const ipFastCheck = Schema.decodeUnknownOption(
  Schema.Struct({
    ok: Schema.Literal(true),
    data: Schema.Struct({
      ip: Schema.String,
      risk: Schema.Number,
      flags: Schema.optional(flags),
      geo: Schema.optional(Schema.Struct({ country_code: Schema.optional(Schema.String) })),
    }),
  }),
);
const ipQuery = Schema.decodeUnknownOption(
  Schema.Struct({
    ip: Schema.String,
    risk: Schema.Struct({
      risk_score: Schema.Number,
      is_datacenter: Schema.optional(Schema.Boolean),
      is_proxy: Schema.optional(Schema.Boolean),
      is_vpn: Schema.optional(Schema.Boolean),
      is_tor: Schema.optional(Schema.Boolean),
    }),
    location: Schema.optional(Schema.Struct({ country_code: Schema.optional(Schema.String) })),
  }),
);
const ipsAl = Schema.decodeUnknownOption(
  Schema.Struct({
    ip: Schema.String,
    health: Schema.Struct({
      score: Schema.Number,
      ipType: Schema.optional(Schema.String),
      coverage: Schema.optional(Schema.Struct({ low: Schema.optional(Schema.Boolean) })),
    }),
    location: Schema.optional(Schema.Struct({ country: Schema.optional(Schema.String) })),
  }),
);

// IPOK 无法评分时也可能返回兼容值 risk=0，不能将其当作满分。
const ipok = Schema.decodeUnknownOption(
  Schema.Struct({
    geo: Schema.Struct({ ip: Schema.String, countryCode: Schema.optional(Schema.String) }),
    risk: Schema.Number,
    riskAssessment: Schema.Struct({
      scoreAvailable: Schema.Literal(true),
      currentSources: Schema.optional(Schema.Array(Schema.String)),
    }),
    evidence: Schema.optional(Schema.Struct({ bucket: Schema.optional(Schema.String) })),
    sources: Schema.optional(
      Schema.Array(
        Schema.Struct({
          source: Schema.String,
          flags: Schema.optional(flags),
        }),
      ),
    ),
  }),
);

const sources: ReadonlyArray<{
  name: ProviderIpDetail["source"];
  url: string;
  read(
    body: unknown,
  ):
    | (Omit<SiteScore, "detail"> & Pick<ProviderIpDetail, "signals" | "via"> & { ip: string })
    | null;
}> = [
  {
    name: "IPfastcheck",
    url: "https://ipfastcheck.com/short/",
    read(body: unknown) {
      const result = ipFastCheck(body);
      if (result._tag === "None") return null;
      const { ip, geo, risk } = result.value.data;
      return {
        ip,
        country: geo?.country_code,
        score: 100 - risk,
        signals: indicators(result.value.data.flags),
      };
    },
  },
  {
    name: "IPQuery",
    url: "https://api.ipquery.io/",
    read(body: unknown) {
      const result = ipQuery(body);
      if (result._tag === "None") return null;
      const { ip, location, risk } = result.value;
      const signals = indicators({
        hosting: risk.is_datacenter,
        proxy: risk.is_proxy,
        vpn: risk.is_vpn,
        tor: risk.is_tor,
      });
      return { ip, country: location?.country_code, score: 100 - risk.risk_score, signals };
    },
  },
  {
    name: "ips.al",
    url: "https://ips.al/api/report/",
    read(body: unknown) {
      const result = ipsAl(body);
      if (result._tag === "None") return null;
      const { ip, location, health } = result.value;
      const signals = indicators({ hosting: health.ipType === "hosting" });
      if (health.coverage?.low) signals.push("limited");
      return { ip, country: location?.country, score: health.score, signals };
    },
  },
  {
    name: "IPOK",
    url: "https://ipok.io/api/ip?ip=",
    read(body: unknown) {
      const result = ipok(body);
      if (result._tag === "None") return null;
      const { geo, risk, riskAssessment, evidence, sources } = result.value;
      const signals = new Set(indicators({ hosting: evidence?.bucket === "datacenter" }));
      const via = new Set<"proxycheck" | "AbuseIPDB">();
      // 只看本轮有效的上游明细，单一来源的标记不当作独立评分。
      for (const { source, flags } of sources ?? []) {
        if (source !== "proxycheck" && source !== "AbuseIPDB") continue;
        if (!riskAssessment.currentSources?.includes(source) || !flags) continue;
        via.add(source);
        for (const signal of indicators(flags)) signals.add(signal);
      }
      return {
        ip: geo.ip,
        country: geo.countryCode,
        score: 100 - risk,
        signals: [...signals],
        via: [...via],
      };
    },
  },
];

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
  cache: IpScoreCache = {},
  refresh = false,
): Promise<ProviderIpReputation | "mismatch" | null> {
  const generation = (cache.generation ?? 0) + 1;
  cache.generation = generation;
  const retryAt = new Map<ProviderIpDetail["source"], number>();
  const get = async (url: string, site?: ProviderIpDetail["source"]) => {
    const isIpok = site === "IPOK";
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
      if (site && response.status === 429) {
        const now = Clock.Clock.defaultValue().currentTimeMillisUnsafe();
        const value = response.headers.get("retry-after")?.trim() ?? "";
        const until = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
        retryAt.set(site, Number.isFinite(until) && until > now ? until : now + scoreLifetime);
      }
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

  const checkedAt = Clock.Clock.defaultValue().currentTimeMillisUnsafe();
  const previous = !refresh && cache.entry?.ip === ip ? cache.entry : undefined;
  // 并行查询同一个完整地址，按固定站点顺序汇总，避免响应先后影响结果。
  const results = await Promise.all(
    sources.map(async (source): Promise<SiteScore | null> => {
      const until = previous?.retryAt.get(source.name);
      if (until && checkedAt < until) {
        retryAt.set(source.name, until);
        return null;
      }
      const saved = previous?.results.find(({ detail }) => detail.source === source.name);
      if (
        saved &&
        checkedAt >= saved.detail.scoredAt &&
        checkedAt - saved.detail.scoredAt < scoreLifetime
      )
        return saved;
      try {
        const isIpok = source.name === "IPOK";
        const body = await get(source.url + (isIpok ? encodeURIComponent(ip) : ip), source.name);
        if (!body || signal.aborted) return null;
        const result = source.read(JSON.parse(body));
        if (!result || normalizeIp(result.ip) !== ip) return null;
        const { score, country } = result;
        if (!Number.isInteger(score) || score < 0 || score > 100) return null;
        const detail: ProviderIpDetail = {
          source: source.name,
          scoredAt: checkedAt,
          signals: result.signals,
          ...(result.via ? { via: result.via } : {}),
        };
        return { detail, score, country };
      } catch {
        // 超时或异常响应只影响当前站点，真实的零分仍然参与平均。
        return null;
      }
    }),
  );
  const valid = results.filter((result) => result !== null);
  if (signal.aborted) return null;
  if (cache.generation === generation) {
    if (valid.length || retryAt.size) cache.entry = { ip, results: valid, retryAt };
    else delete cache.entry;
  }
  if (valid.length === 0) return null;
  const scores: Record<keyof ProviderIpReputation["scores"], number | null> = {
    IPfastcheck: null,
    IPQuery: null,
    "ips.al": null,
    IPOK: null,
  };
  for (const result of valid) scores[result.detail.source] = result.score;
  return {
    ...(reference ? { reference } : {}),
    scores,
    address: maskAddress(ip),
    country: valid.find(({ country }) => country && /^[A-Z]{2}$/.test(country))?.country ?? null,
    score: valid.reduce((sum, result) => sum + result.score, 0) / valid.length,
    checkedAt,
    ...(retryAt.size ? { rateLimited: [...retryAt.keys()] } : {}),
    details: valid.map(({ detail }) => detail),
  };
}
