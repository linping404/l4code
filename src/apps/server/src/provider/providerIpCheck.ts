import type { ProviderIpTarget } from "@t3tools/contracts/server";
import * as Effect from "effect/Effect";
import type * as Undici from "undici";
import { loadUndici, makeHttp1Dispatcher } from "../outboundHttp.ts";
import { checkIpReputation, type IpScoreCache } from "./ipReputation.ts";

// 复用提供商进程的代理设置。独立连接池避免切换节点后复用旧隧道。
export function makeProviderIpCheck(env: NodeJS.ProcessEnv) {
  const proxy = {
    httpProxy: env.http_proxy ?? env.HTTP_PROXY ?? "",
    httpsProxy: env.https_proxy ?? env.HTTPS_PROXY ?? env.all_proxy ?? env.ALL_PROXY ?? "",
    noProxy: env.no_proxy ?? env.NO_PROXY ?? "",
  };
  const cache: IpScoreCache = {};
  return (target: ProviderIpTarget, refresh = false) =>
    Effect.tryPromise({
      try: async (signal) => {
        const undici = loadUndici();
        // 部分 VPN 会重置较大的 TLS 握手包。仅为诊断请求使用较短的曲线列表。
        const dispatcher = makeHttp1Dispatcher(
          undici,
          { connect: { ecdhCurve: "X25519:P-256:P-384" } },
          proxy,
        );
        try {
          const request = ((url, options) =>
            undici.fetch(
              url as Undici.RequestInfo,
              { ...options, dispatcher } as Undici.RequestInit,
            )) as typeof fetch;
          return await checkIpReputation(target, signal, request, cache, refresh);
        } finally {
          await dispatcher.destroy();
        }
      },
      catch: () => null,
    }).pipe(Effect.orElseSucceed(() => null));
}
