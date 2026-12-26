import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { deriveProviderInstanceEntries } from "../src/providerInstances";
import type { ModelPreset } from "../src/components/chat/modelPresets";

const first = ProviderInstanceId.make("first");
const second = ProviderInstanceId.make("second");
const model = "test-model";
export const serviceTierDescriptor = {
  id: "serviceTier",
  label: "Service Tier",
  type: "select",
  currentValue: "default",
  options: [
    { id: "default", label: "Standard", isDefault: true },
    { id: "priority", label: "Fast" },
  ],
} as const;
const entries = deriveProviderInstanceEntries(
  [first, second].map((instanceId) => ({
    instanceId,
    driver: ProviderDriverKind.make(instanceId === first ? "codex" : "claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-01-01T00:00:00.000Z",
    models: [
      {
        slug: model,
        name: model,
        isCustom: false,
        capabilities: {
          optionDescriptors: [
            {
              type: "select",
              id: "effort",
              label: "Effort",
              options: [
                { id: "low", label: "Low", isDefault: true },
                { id: "high", label: "High" },
              ],
            },
          ],
        },
      },
    ],
    skills: [],
    slashCommands: [],
  })),
);
const catalog = new Map(entries.map((entry) => [entry.instanceId, entry.models]));
const low: ModelPreset = {
  enabled: true,
  id: "one",
  model,
  instanceId: first,
  effort: { id: "effort", value: "low" },
};
const high: ModelPreset = { ...low, id: "two", effort: { id: "effort", value: "high" } };
const third: ModelPreset = { ...high, id: "three", instanceId: second };
const input = {
  entries,
  catalog,
  lockedInstanceId: first,
  lockedProvider: null,
  lockedContinuationGroupKey: null,
  disabledReason: () => null,
  presets: [low, high, third],
};
export const modelPresetFixture = {
  first,
  second,
  model,
  entries,
  catalog,
  low,
  high,
  third,
  input,
};
