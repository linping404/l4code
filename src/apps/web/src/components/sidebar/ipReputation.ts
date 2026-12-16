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

const sources = [
  {
    name: "IPfastcheck",
    url: "https://ipfastcheck.com/check",
    read(body: unknown) {
      const result = ipFastCheck(body);
      if (result._tag === "None") return null;
      const { ip, geo, risk } = result.value.data;
      return { ip, country: geo?.country_code, score: 100 - risk };
    },
  },
  {
    name: "IPQuery",
    url: "https://api.ipquery.io/?format=json",
    read(body: unknown) {
      const result = ipQuery(body);
      if (result._tag === "None") return null;
      const { ip, location, risk } = result.value;
      return { ip, country: location?.country_code, score: 100 - risk.risk_score };
    },
  },
  {
    name: "ips.al",
    url: "https://ips.al/json",
    read(body: unknown) {
      const result = ipsAl(body);
      if (result._tag === "None") return null;
      const { ip, location, health } = result.value;
      return { ip, country: location?.country, score: health.score };
    },
  },
] as const;

export const ipSourceNames = sources.map((source) => source.name).join(" → ");

function maskAddress(ip: string) {
  if (/^[\da-f:]+$/i.test(ip) && ip.includes(":") && URL.canParse(`https://[${ip}]/`)) {
    return ip.split(":").slice(0, 2).join(":") + ":…";
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || !URL.canParse(`https://${ip}/`)) return null;
  const [first, second, , last] = ip.split(".");
  return `${first}.${second}.*.${last}`;
}

export async function checkIpReputation(signal: AbortSignal) {
  // 每个站点只查询它自己看到的出口，分流时不混用不同请求的地址与得分。
  for (const source of sources) {
    if (signal.aborted) return null;
    try {
      const response = await fetch(source.url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        cache: "no-store",
      });
      if (!response.ok) continue;
      const result = source.read(await response.json());
      if (!result || signal.aborted) continue;
      const { score, country } = result;
      const address = maskAddress(result.ip);
      if (!address || !Number.isInteger(score) || score < 0 || score > 100) continue;
      return {
        source: source.name,
        address,
        country: country && /^[A-Z]{2}$/.test(country) ? country : null,
        score,
        checkedAt: Date.now(),
      };
    } catch {
      // 单站超时、跨域失败或返回非 JSON 时继续尝试下一站。
    }
  }
  return null;
}

export type IpReputation = NonNullable<Awaited<ReturnType<typeof checkIpReputation>>>;
