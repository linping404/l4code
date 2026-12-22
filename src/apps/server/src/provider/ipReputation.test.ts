import { expect, it, vi } from "vite-plus/test";
import { checkIpReputation, type IpScoreCache } from "./ipReputation.ts";

const host = "chatgpt.com";
const ip = "203.0.113.24";
const trace = `h=${host}\nip=${ip}\n`;

it("starts all four checks together and averages the same IP's scores including zero", async () => {
  const request = vi.fn<typeof fetch>();
  let startedBeforeFirstReply = 0;
  request
    .mockResolvedValueOnce(new Response(trace))
    .mockImplementationOnce(async () => {
      await Promise.resolve();
      startedBeforeFirstReply = request.mock.calls.length - 1;
      return Response.json({ ok: true, data: { ip, risk: 100, geo: { country_code: "US" } } });
    })
    .mockResolvedValueOnce(Response.json({ ip, risk: { risk_score: 0 } }))
    .mockResolvedValueOnce(Response.json({ ip, health: { score: 70 } }))
    .mockResolvedValueOnce(
      Response.json({
        geo: { ip, countryCode: "US" },
        risk: 3,
        riskAssessment: { scoreAvailable: true },
      }),
    );
  const result = await checkIpReputation(host, new AbortController().signal, request);
  expect(startedBeforeFirstReply).toBe(4);
  expect(result).not.toHaveProperty("reference");
  expect(result).toMatchObject({
    scores: { IPfastcheck: 0, IPQuery: 100, "ips.al": 70, IPOK: 97 },
    score: 66.75,
    address: "203.0.*.24",
    country: "US",
  });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://chatgpt.com/cdn-cgi/trace",
    `https://ipfastcheck.com/short/${ip}`,
    `https://api.ipquery.io/${ip}`,
    `https://ips.al/api/report/${ip}`,
    `https://ipok.io/api/ip?ip=${ip}`,
  ]);
  for (const [, options] of request.mock.calls) {
    expect(options).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    });
  }
});

it("retries a reset on the same host without switching to a visitor lookup", async () => {
  const reset = new TypeError("fetch failed", {
    cause: Object.assign(new Error(), { code: "ECONNRESET" }),
  });
  const request = vi.fn<typeof fetch>().mockRejectedValue(reset);
  expect(await checkIpReputation(host, new AbortController().signal, request)).toBeNull();
  expect(request.mock.calls.map(([url]) => url)).toEqual(
    Array(2).fill("https://chatgpt.com/cdn-cgi/trace"),
  );
});

it.each([
  "",
  "ip=1.1.1.1",
  "h=example.org\nip=1.1.1.1",
  `${trace}ip=${ip}`,
  `${trace}h=${host}`,
  `h=${host}\nip=::1%lo`,
  `h=${host}\nip=1.1.1.1/path`,
])("skips all scoring for an unusable trace %j", async (body) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body));
  expect(await checkIpReputation(host, new AbortController().signal, request)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

it("rejects another IP, accepts equivalent IPv6 spelling and masks the result", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(`h=${host}\r\nip=2001:0DB8::1\r\n`))
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: 5 } }))
    .mockResolvedValueOnce(Response.json({ ip: "2001:db8:0:0:0:0:0:1", risk: { risk_score: 0 } }))
    .mockResolvedValueOnce(Response.json({ health: { score: 90 } }))
    .mockResolvedValueOnce(
      Response.json({
        geo: { ip: "2001:db8::1" },
        risk: 9,
        riskAssessment: { scoreAvailable: true },
      }),
    );
  expect(await checkIpReputation(host, new AbortController().signal, request)).toMatchObject({
    scores: { IPfastcheck: null, IPQuery: 100, "ips.al": null, IPOK: 91 },
    score: 95.5,
    address: "2001:db8:…",
  });
  expect(request.mock.calls[2]?.[0]).toBe("https://api.ipquery.io/2001:db8::1");
  expect(request.mock.calls[4]?.[0]).toBe("https://ipok.io/api/ip?ip=2001%3Adb8%3A%3A1");
});

it.each([{ scoreAvailable: false }, {}, undefined])(
  "ignores IPOK's placeholder zero without an available score (%j)",
  async (riskAssessment) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(trace))
      .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"))
      .mockResolvedValueOnce(Response.json({ ip, risk: { risk_score: null } }))
      .mockResolvedValueOnce(Response.json({ ip, health: { score: 73 } }))
      .mockResolvedValueOnce(Response.json({ geo: { ip }, risk: 0, riskAssessment }));
    expect(await checkIpReputation(host, new AbortController().signal, request)).toMatchObject({
      scores: { IPfastcheck: null, IPQuery: null, "ips.al": 73, IPOK: null },
      score: 73,
    });
    expect(request.mock.calls[3]?.[0]).toBe(`https://ips.al/api/report/${ip}`);
  },
);

it("does not round a partial average or count an IPOK result for another IP", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: 5 } }))
    .mockResolvedValueOnce(Response.json({ ip, risk: { risk_score: 0 } }))
    .mockResolvedValueOnce(Response.json({ ip, health: { score: 70 } }))
    .mockResolvedValueOnce(
      Response.json({
        geo: { ip: "203.0.114.24" },
        risk: 0,
        riskAssessment: { scoreAvailable: true },
      }),
    );
  expect(await checkIpReputation(host, new AbortController().signal, request)).toMatchObject({
    scores: { IPfastcheck: 95, IPQuery: 100, "ips.al": 70, IPOK: null },
    score: 265 / 3,
  });
});

it("returns no score for invalid scores and addresses", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: -1 } }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ ip: "1.1.1.1", health: { score: 90 } }))
    .mockResolvedValueOnce(
      Response.json({ geo: { ip }, risk: 101, riskAssessment: { scoreAvailable: true } }),
    );
  expect(await checkIpReputation(host, new AbortController().signal, request)).toBeNull();
  expect(request).toHaveBeenCalledTimes(5);
});

it("discards partial scores and aborts all outstanding requests on cancellation", async () => {
  const controller = new AbortController();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: 2 } }))
    .mockImplementation(async () => {
      await Promise.resolve();
      controller.abort();
      throw new DOMException("stopped", "AbortError");
    });
  const cache: IpScoreCache = {};
  expect(await checkIpReputation(host, controller.signal, request, cache)).toBeNull();
  expect(cache.entry).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(5);
  for (const [, options] of request.mock.calls.slice(1))
    expect(options?.signal?.aborted).toBe(true);
});

const claudeTrace = `h=api.anthropic.com\nip=${ip}\n`;

it("probes both Gemini references in parallel and rejects a mismatch hidden by masking", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(new Response(claudeTrace.replace(ip, "203.0.114.24")));
  const result = checkIpReputation("gemini", new AbortController().signal, request);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "https://chatgpt.com/cdn-cgi/trace",
    "https://api.anthropic.com/cdn-cgi/trace",
  ]);
  expect(await result).toBe("mismatch");
  expect(request).toHaveBeenCalledTimes(2);
});

it("scores equivalent IPv6 references in one round of four for Gemini", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace.replace(ip, "2001:DB8::1")))
    .mockResolvedValueOnce(new Response(claudeTrace.replace(ip, "2001:0db8:0:0:0:0:0:1")))
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip: "2001:db8::1", risk: 7 } }))
    .mockRejectedValue(new Error("unavailable"));
  expect(await checkIpReputation("gemini", new AbortController().signal, request)).toMatchObject({
    reference: "both",
    address: "2001:db8:…",
    score: 93,
  });
  expect(request.mock.calls[2]?.[0]).toBe("https://ipfastcheck.com/short/2001:db8::1");
  expect(request).toHaveBeenCalledTimes(6);
});

it.each(["chatgpt.com", "api.anthropic.com"])(
  "reports only the available Gemini reference %s",
  async (reference) => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(reference === host ? trace : "invalid"))
      .mockResolvedValueOnce(
        reference === host ? new Response(null, { status: 403 }) : new Response(claudeTrace),
      )
      .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: 0 } }))
      .mockRejectedValue(new Error("unavailable"));
    expect(await checkIpReputation("gemini", new AbortController().signal, request)).toMatchObject({
      reference,
      score: 100,
    });
    expect(request.mock.calls[2]?.[0]).toBe(`https://ipfastcheck.com/short/${ip}`);
  },
);

it("does not score when neither Gemini reference is available", async () => {
  const request = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
  expect(await checkIpReputation("gemini", new AbortController().signal, request)).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

it("discards Gemini references when the caller switches away during a check", async () => {
  const controller = new AbortController();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(new Response(claudeTrace));
  const result = checkIpReputation("gemini", controller.signal, request);
  controller.abort();
  expect(await result).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

function scoringRound(address = ip, risk = 3) {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace.replace(ip, address)))
    .mockResolvedValueOnce(
      Response.json({ ok: true, data: { ip: address, risk: 5, flags: { vpn: true } } }),
    )
    .mockResolvedValueOnce(
      Response.json({ ip: address, risk: { risk_score: 0, is_datacenter: true, is_tor: true } }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ip: address,
        health: { score: 55, ipType: "hosting", coverage: { low: true } },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        geo: { ip: address },
        risk,
        riskAssessment: { scoreAvailable: true, currentSources: ["proxycheck", "other"] },
        evidence: { bucket: "datacenter" },
        sources: [
          { source: "proxycheck", flags: { proxy: true, hosting: true } },
          { source: "AbuseIPDB", flags: { abuser: true } },
          { source: "other", flags: { tor: true } },
        ],
      }),
    );
}

it("keeps evidence per site and only includes current, supported IPOK sources", async () => {
  expect(await checkIpReputation(host, new AbortController().signal, scoringRound())).toMatchObject(
    {
      details: [
        { source: "IPfastcheck", signals: ["vpn"] },
        { source: "IPQuery", signals: ["hosting", "tor"] },
        { source: "ips.al", signals: ["hosting", "limited"] },
        { source: "IPOK", signals: ["hosting", "proxy"], via: ["proxycheck"] },
      ],
    },
  );
});

it("probes every time, expires at two hours without sliding and allows a forced refresh", async () => {
  const cache: IpScoreCache = {};
  const signal = new AbortController().signal;
  const start = 1_700_000_000_000;
  const now = vi.spyOn(Date, "now").mockReturnValue(start);
  try {
    await checkIpReputation(host, signal, scoringRound(), cache);
    now.mockReturnValue(start + 7_199_999);
    const hit = scoringRound();
    expect(await checkIpReputation(host, signal, hit, cache)).toMatchObject({
      checkedAt: start + 7_199_999,
      details: expect.arrayContaining([expect.objectContaining({ scoredAt: start })]),
    });
    expect(hit).toHaveBeenCalledTimes(1);
    now.mockReturnValue(start + 7_200_000);
    const expired = scoringRound(ip, 40);
    expect(await checkIpReputation(host, signal, expired, cache)).toMatchObject({
      scores: { IPOK: 60 },
    });
    expect(expired).toHaveBeenCalledTimes(5);
    const manual = scoringRound(ip, 10);
    expect(await checkIpReputation(host, signal, manual, cache, true)).toMatchObject({
      scores: { IPOK: 90 },
    });
    expect(manual).toHaveBeenCalledTimes(5);
  } finally {
    now.mockRestore();
  }
});

it("only retries missing sites and does not reuse a score for a different IP with the same mask", async () => {
  const cache: IpScoreCache = {};
  const signal = new AbortController().signal;
  await checkIpReputation(host, signal, scoringRound(ip, -1), cache);
  const retry = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(trace))
    .mockResolvedValueOnce(
      Response.json({
        geo: { ip },
        risk: 8,
        riskAssessment: { scoreAvailable: true, currentSources: ["AbuseIPDB"] },
        sources: [{ source: "AbuseIPDB", flags: { abuser: true } }],
      }),
    );
  expect(await checkIpReputation(host, signal, retry, cache)).toMatchObject({
    scores: { IPfastcheck: 95, IPQuery: 100, "ips.al": 55, IPOK: 92 },
    details: expect.arrayContaining([
      expect.objectContaining({ source: "IPOK", signals: ["abuse"], via: ["AbuseIPDB"] }),
    ]),
  });
  expect(retry.mock.calls.map(([url]) => url)).toEqual([
    "https://chatgpt.com/cdn-cgi/trace",
    "https://ipok.io/api/ip?ip=" + ip,
  ]);
  const changed = scoringRound("203.0.114.24");
  expect(await checkIpReputation(host, signal, changed, cache)).toMatchObject({
    address: "203.0.*.24",
    scores: { IPOK: 97 },
  });
  expect(changed).toHaveBeenCalledTimes(5);
});

it("does not overwrite a newer result when the older probe finishes last", async () => {
  const cache: IpScoreCache = {};
  const signal = new AbortController().signal;
  const delayed = Promise.withResolvers<Response>();
  const slow = vi
    .fn<typeof fetch>()
    .mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: 90 } }))
    .mockRejectedValue(new Error("offline"));
  const pending = checkIpReputation(host, signal, slow, cache, true);
  await checkIpReputation(host, signal, scoringRound(), cache, true);
  delayed.resolve(new Response(trace));
  await pending;
  const hit = scoringRound();
  expect(await checkIpReputation(host, signal, hit, cache)).toMatchObject({
    scores: { IPfastcheck: 95, IPOK: 97 },
  });
  expect(hit).toHaveBeenCalledTimes(1);
});

it("backs off only the rate-limited site until Retry-After expires", async () => {
  const cache: IpScoreCache = {};
  const signal = new AbortController().signal;
  const start = 1_700_000_000_000;
  const now = vi.spyOn(Date, "now").mockReturnValue(start);
  try {
    await checkIpReputation(host, signal, scoringRound(ip, -1), cache);
    const limited = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(trace))
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "1800" } }),
      );
    expect(await checkIpReputation(host, signal, limited, cache)).toMatchObject({
      rateLimited: ["IPOK"],
    });
    now.mockReturnValue(start + 600_000);
    const waiting = scoringRound();
    expect(await checkIpReputation(host, signal, waiting, cache)).toMatchObject({
      rateLimited: ["IPOK"],
      scores: { IPOK: null },
    });
    expect(waiting).toHaveBeenCalledTimes(1);
    now.mockReturnValue(start + 1_800_000);
    const recovered = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(trace))
      .mockResolvedValueOnce(
        Response.json({ geo: { ip }, risk: 5, riskAssessment: { scoreAvailable: true } }),
      );
    expect(await checkIpReputation(host, signal, recovered, cache)).toMatchObject({
      scores: { IPOK: 95 },
    });
    expect(recovered).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});
