import { RegistryContext } from "@effect/atom-react";
import {
  providerIpTarget,
  type ProviderIpTarget,
  type ServerProvider,
} from "@t3tools/contracts/server";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Atom from "effect/reactivity/Atom";
import { useContext, useLayoutEffect } from "react";

export interface IpCheckTarget {
  readonly environmentId: EnvironmentId;
  readonly input: {
    readonly instanceId: ProviderInstanceId;
    readonly model: string;
    readonly target: ProviderIpTarget;
  };
}

export const ipCheckTargetAtom = Atom.make<IpCheckTarget | null>(null).pipe(Atom.keepAlive);

// 复用输入框已经解析的目标，包含草稿、会话锁定和远程环境。
export function useIpCheckTarget(
  environmentId: EnvironmentId | undefined,
  provider: ServerProvider | null,
  selectedModel: string | null,
) {
  const registry = useContext(RegistryContext);
  const instanceId = provider?.instanceId;
  const model = selectedModel
    ? (provider?.models.find((entry) => entry.aliases?.includes(selectedModel))?.slug ??
      selectedModel)
    : provider?.models.find((entry) => entry.isDefault)?.slug;
  const destination = provider && model ? providerIpTarget(provider, model) : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 侧栏在输入框外，切换目标时要在绘制前撤下旧评分。
  useLayoutEffect(() => {
    if (!environmentId || !instanceId || !model || !destination) return;
    const target = { environmentId, input: { instanceId, model, target: destination } };
    registry.set(ipCheckTargetAtom, target);
    return () => {
      if (registry.get(ipCheckTargetAtom) === target) registry.set(ipCheckTargetAtom, null);
    };
  }, [registry, environmentId, instanceId, model, destination]);
}
