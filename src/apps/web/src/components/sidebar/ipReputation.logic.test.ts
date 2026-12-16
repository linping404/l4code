import { expect, it, vi } from "vite-plus/test";
import { checkIpReputation } from "./ipReputation";

const ip = "203.0.113.24";

it("keeps a genuine zero and stops at the first usable score", async () => {
  using request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ ok: true, data: { ip, risk: 100 } }));
  const result = await checkIpReputation(new AbortController().signal);
  expect(result).toMatchObject({ source: "IPfastcheck", score: 0, address: "203.0.*.24" });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://ipfastcheck.com/check",
    expect.objectContaining({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    }),
  );
});

it("keeps the backup's IP and score together and never inverts a reputation score", async () => {
  using request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ ip: "2001:db8::1", risk: { risk_score: 0 } }))
    .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"))
    .mockResolvedValueOnce(Response.json({ ip, risk: { risk_score: null } }))
    .mockResolvedValueOnce(Response.json({ ip, health: { score: 73 } }));
  const signal = new AbortController().signal;
  expect(await checkIpReputation(signal)).toMatchObject({
    source: "IPQuery",
    score: 100,
    address: "2001:db8:…",
  });
  expect(await checkIpReputation(signal)).toMatchObject({
    source: "ips.al",
    score: 73,
    address: "203.0.*.24",
  });
  expect(request).toHaveBeenCalledTimes(5);
});

it("returns no score when every response is unusable", async () => {
  using request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ ok: true, data: { ip, risk: -1 } }))
    .mockResolvedValueOnce(new Response("unavailable"))
    .mockResolvedValueOnce(Response.json({ ip: "invalid", health: { score: 90 } }));
  expect(await checkIpReputation(new AbortController().signal)).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
});

it("never contacts a backup after cancellation", async () => {
  const controller = new AbortController();
  using request = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    controller.abort();
    throw new DOMException("stopped", "AbortError");
  });
  expect(await checkIpReputation(controller.signal)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
