import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ProviderIpHost, ServerProvider } from "@t3tools/contracts/server";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import * as Schema from "effect/Schema";
import { render, act, fakeTimers } from "../../../test/render";
import { useIpCheckTarget } from "./ipReputation";
import { SidebarIpReputation } from "./SidebarIpReputation";

import { serverEnvironment } from "../../state/server";
import * as Effect from "effect/Effect";

const decodeProvider = Schema.decodeUnknownSync(ServerProvider);
const lookup = vi.fn();
function interceptCheck() {
  return vi
    .spyOn(serverEnvironment.checkProviderIp, "run")
    .mockImplementation((_registry, input) =>
      Effect.promise(async (signal) => (await lookup(input, { signal })).value),
    );
}

function Panel({ host, model }: { host?: ProviderIpHost; model?: string }) {
  const driver = host ? "codex" : "antigravity";
  const provider = {
    driver,
    enabled: true,
    installed: true,
    instanceId: ProviderInstanceId.make(driver),
    auth: { status: "authenticated", ...(host ? { ipCheckHost: host } : {}) },
    models: [],
  };
  useIpCheckTarget(
    EnvironmentId.make("remote"),
    decodeProvider({
      ...provider,
      status: "ready",
      version: "1.0.0",
      checkedAt: "2026-04-10T00:00:00.000Z",
    }),
    model ?? (host ? "gpt-6.3-astra" : "deepseek-v3"),
  );
  return (
    <ul style={{ width: 300, paddingTop: "calc(100vh - 44px)" }}>
      <SidebarIpReputation />
    </ul>
  );
}
const success = {
  _tag: "Success",
  value: {
    address: "203.0.*.24",
    scores: { IPfastcheck: 95, IPQuery: 100, "ips.al": 70, IPOK: 97 },
    score: 90.5,
    country: "US",
    checkedAt: 1700000000000,
  },
};

it("uses the selected environment and never shows another host's score", async () => {
  using _command = interceptCheck();
  lookup.mockReset().mockResolvedValue(success);
  await using screen = await render(<Panel host="chatgpt.com" />, { locale: "zh" });
  const trigger = screen.getByRole("button", { name: /IP 纯净度/ });
  await trigger.click();
  expect(lookup).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "立即检测" }).click();
  await expect.element(page.getByText("90.5/100")).toBeVisible();
  expect(lookup.mock.calls[0]?.[0]).toEqual({
    environmentId: "remote",
    input: { instanceId: "codex", target: "chatgpt.com", model: "gpt-6.3-astra", refresh: true },
  });
  expect(document.body.innerText).toContain("203.0.*.24");
  expect(document.body.innerText).toContain("4/4");
  expect(screen.container.querySelector(".bg-warning")).toBeTruthy();
  expect(screen.container.innerText).toContain("90.5");
  expect(document.querySelector('a[href="https://ipok.io/"]')?.textContent).toBe("IPOK");
  expect(document.body.innerText).toContain("97");

  expect(document.body.innerText).toContain("chatgpt.com");
  await screen.rerender(<Panel host="api.openai.com" />);
  await expect.element(trigger).toHaveAccessibleName(/未检查/);
  await trigger.click();
  await expect.element(page.getByText("api.openai.com")).toBeVisible();
  lookup.mockImplementationOnce(() => new Promise(() => {}));
  await page.getByRole("button", { name: "立即检测" }).click();
  await screen.rerender(<Panel />);
  expect(lookup.mock.calls[1]?.[1].signal.aborted).toBe(true);
  expect(screen.container.querySelector("button")).toBeNull();
  expect(document.body.innerText).not.toContain("90.5/100");
});

it("expires the score and only repeats while automatic checks are enabled", async () => {
  using _command = interceptCheck();
  lookup.mockReset().mockResolvedValue(success);
  await using screen = await render(<Panel host="chatgpt.com" />);
  await screen.getByRole("button", { name: /IP reputation/ }).click();
  using _timers = fakeTimers();
  const toggle = document.querySelector<HTMLElement>('[role="switch"]')!;
  await act(async () => {
    toggle.click();
  });
  expect(lookup).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(600000));
  await act(async () => vi.advanceTimersByTimeAsync(5));
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(lookup.mock.calls[1]?.[0].input.refresh).toBe(false);
  await act(async () => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(document.body.innerText).not.toContain("90.5/100");
  await act(async () => {
    toggle.click();
  });
  await act(async () => vi.advanceTimersByTimeAsync(600010));
  expect(lookup).toHaveBeenCalledTimes(2);
});

it("shows estimated sources, hides mismatches and stops checks for domestic models", async () => {
  using _command = interceptCheck();
  localStorage.removeItem("l4:ip-reputation:auto");
  await page.viewport(480, 520);
  const answer = (reference: string) => ({
    ...success,
    value: {
      ...success.value,
      scores: { IPfastcheck: 95, IPQuery: 100, "ips.al": 70, IPOK: null },
      score: 265 / 3,
      reference,
    },
  });
  lookup
    .mockReset()
    .mockResolvedValueOnce(answer("both"))
    .mockResolvedValueOnce(answer("api.anthropic.com"))
    .mockResolvedValueOnce({ _tag: "Success", value: "mismatch" })
    .mockResolvedValueOnce({ _tag: "Success", value: null });
  await using screen = await render(<Panel model="gemini-4-hydrogen" />, { locale: "zh" });
  await screen.getByRole("button", { name: /IP 纯净度/ }).click();
  const check = page.getByRole("button", { name: "立即检测" });
  await check.click();
  await expect.element(page.getByText("≈88.33/100")).toBeVisible();
  expect(screen.container.innerText).toContain("≈88.33");
  expect(document.body.innerText).toContain("3/4");
  expect(screen.container.querySelector(".bg-warning")).toBeTruthy();
  expect(document.body.innerText).toContain("–");
  expect(lookup.mock.calls[0]?.[0].input).toEqual({
    target: "gemini",
    model: "gemini-4-hydrogen",
    instanceId: "antigravity",
    refresh: true,
  });
  expect(document.body.innerText).toContain("chatgpt.com + api.anthropic.com");

  await check.click();
  await expect.element(page.getByText("api.anthropic.com", { exact: true })).toBeVisible();
  expect(document.body.innerText).not.toContain("chatgpt.com");
  await check.click();
  await expect.element(page.getByText("AI 服务出口不一致", { exact: true })).toBeVisible();
  expect(screen.container.querySelector(".bg-warning")).toBeTruthy();
  expect(document.body.innerText).toContain("本次未向评分站提交 IP。");

  expect(document.body.innerText).not.toContain("≈88.33");
  await check.click();
  await expect.element(page.getByText(/未获取到评分/)).toBeVisible();
  await screen.rerender(<Panel model="qwen3" />);
  expect(screen.container.querySelector("button")).toBeNull();
  expect(lookup).toHaveBeenCalledTimes(4);
});
it("cancels the running automatic check and does not schedule a new one while hidden", async () => {
  using _command = interceptCheck();
  localStorage.setItem("l4:ip-reputation:auto", "true");
  lookup.mockReset().mockImplementation(() => new Promise(() => {}));
  await using screen = await render(<Panel model="gemini-3.8-flash" />);
  await vi.waitFor(() => expect(lookup).toHaveBeenCalledTimes(1));
  await screen.rerender(<Panel model="glm-5" />);
  expect(lookup.mock.calls[0]?.[1].signal.aborted).toBe(true);
  using _timers = fakeTimers();
  await act(async () => vi.advanceTimersByTimeAsync(1200010));
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(screen.container.querySelector("button")).toBeNull();
  localStorage.removeItem("l4:ip-reputation:auto");
});
it("shows cached evidence and limits, and only turns green for complete unflagged scores", async () => {
  using _command = interceptCheck();
  localStorage.removeItem("l4:ip-reputation:auto");
  const high = {
    ...success.value,
    scores: { IPfastcheck: 95, IPQuery: 100, "ips.al": 92, IPOK: 97 },
    score: 96,
  };
  const details = Object.keys(high.scores).map((source) => ({
    source,
    scoredAt: high.checkedAt - 600000,
    signals: source === "IPQuery" ? ["hosting"] : [],
    via: source === "IPOK" ? ["proxycheck", "AbuseIPDB"] : [],
  }));
  lookup
    .mockReset()
    .mockResolvedValueOnce({ _tag: "Success", value: { ...high, details } })
    .mockResolvedValueOnce({
      _tag: "Success",
      value: {
        ...high,
        rateLimited: ["IPOK"],
        score: 287 / 3,
        scores: { ...high.scores, IPOK: null },
      },
    })
    .mockResolvedValueOnce({ _tag: "Success", value: high });
  await page.viewport(480, 650);
  await using screen = await render(<Panel host="chatgpt.com" />, { locale: "zh" });
  await screen.getByRole("button", { name: /IP 纯净度/ }).click();
  const check = page.getByRole("button", { name: "立即检测" });
  await check.click();
  await expect.element(page.getByText(/缓存于/)).toBeVisible();
  expect(document.body.innerText).toContain("机房");
  expect(document.body.innerText).toContain("proxycheck + AbuseIPDB");
  expect(screen.container.querySelector(".bg-warning")).toBeTruthy();
  await check.click();
  await expect.element(page.getByText("已限流")).toBeVisible();
  expect(document.body.innerText).not.toContain("缓存于");
  expect(screen.container.querySelector(".bg-warning")).toBeTruthy();
  await check.click();
  await expect.element(page.getByText("96/100")).toBeVisible();
  expect(screen.container.querySelector(".bg-success")).toBeTruthy();
});
