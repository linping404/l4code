import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import { DEFAULT_MODEL, ProviderOptionSelection } from "@t3tools/contracts/model";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ModelSelection } from "@t3tools/contracts/modelSelection";
import { type ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import {
  createModelSelection,
  getProviderOptionCurrentValue,
  getProviderOptionDescriptors,
} from "@t3tools/shared/model";
import * as Schema from "effect/Schema";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../../providerInstances";
import { getProviderModelCapabilities } from "../../providerModels";

const Preset = Schema.Struct({
  id: Schema.NonEmptyString,
  enabled: Schema.Boolean,
  instanceId: ProviderInstanceId,
  model: Schema.NonEmptyString,
  effort: Schema.NullOr(ProviderOptionSelection),
});
export type ModelPreset = typeof Preset.Type;

const PresetSettings = Schema.Struct({
  shortcut: Schema.Literals(["ctrl", "ctrl-alt", "ctrl-shift", "off"]),
  activeGroupId: Schema.NonEmptyString,
  groups: Schema.Array(
    Schema.Struct({
      id: Schema.NonEmptyString,
      name: Schema.String,
      presets: Schema.Array(Preset),
    }),
  ),
});
export type ModelPresetSettings = typeof PresetSettings.Type;
export type ModelPresetGroup = ModelPresetSettings["groups"][number];

const DEFAULT_PRESETS: ModelPresetSettings = {
  shortcut: "ctrl",
  activeGroupId: "default",
  groups: [{ id: "default", name: "", presets: [] }],
};

const presetStorageKey = (id: string) => `t3code:model-presets:v1:${id}`;

export function initializeDiyModelPresets(environmentId: string) {
  const key = presetStorageKey(environmentId);
  // 用户清空分组或关闭快捷键后仍有记录，不能重新填入。
  if (localStorage.getItem(key) !== null) return;
  const presets = ["low", "medium", "high"].map((value) => ({
    id: `codex-${value}`,
    enabled: true,
    instanceId: ProviderInstanceId.make("codex"),
    model: DEFAULT_MODEL,
    effort: { id: "reasoningEffort", value },
  }));
  writeLocalStorageValue(
    key,
    { ...DEFAULT_PRESETS, groups: [{ ...DEFAULT_PRESETS.groups[0]!, presets }] },
    DEFAULT_PRESETS,
    PresetSettings,
  );
}

export function useModelPresets(environmentId: EnvironmentId) {
  // 不同环境的同名实例可能指向不同账号。只在当前设备、当前环境复用配置。
  const [settings, save] = useLocalStorage(
    presetStorageKey(environmentId),
    DEFAULT_PRESETS,
    PresetSettings,
  );
  const group =
    settings.groups.find((entry) => entry.id === settings.activeGroupId) ??
    settings.groups[0] ??
    DEFAULT_PRESETS.groups[0]!;
  return { settings, group, save };
}

export function presetEffortControl(
  entry: ProviderInstanceEntry,
  model: string,
  selection?: ModelSelection,
) {
  const caps = getProviderModelCapabilities(entry.models, model, entry.driverKind);
  return getProviderOptionDescriptors({
    caps,
    selections: selection?.options,
  }).find(isReasoningControl);
}

export function defaultPresetEffort(
  entry: ProviderInstanceEntry,
  model: string,
): ProviderOptionSelection | null {
  const control = presetEffortControl(entry, model);
  if (!control) return null;
  const value = getProviderOptionCurrentValue(control);
  if (value === undefined) return null;
  if (
    control.type === "select" &&
    !selectableProviderOptionChoices(control).some((option) => option.id === value)
  )
    return null;
  return { id: control.id, value };
}

export type PresetCatalog = ReadonlyMap<
  ProviderInstanceId,
  ReadonlyArray<{
    slug: string;
    name: string;
    isUnavailable?: boolean | undefined;
    subProvider?: string | undefined;
  }>
>;

export function resolveModelPreset(
  preset: ModelPreset,
  entry: ProviderInstanceEntry | undefined,
  catalog: PresetCatalog,
) {
  if (!entry || !isProviderInstancePickerReady(entry)) return null;
  const model = catalog.get(entry.instanceId)?.find((option) => option.slug === preset.model);
  if (
    !model ||
    model.isUnavailable ||
    (model.subProvider &&
      entry.snapshot.subProviders?.some(
        (part) => part.name === model.subProvider && part.unavailableReason,
      ))
  )
    return null;
  const effort = preset.effort ?? defaultPresetEffort(entry, preset.model);
  let effortLabel: string | boolean | undefined;
  if (effort) {
    const control = presetEffortControl(entry, preset.model);
    if (control?.id !== effort.id) return null;
    if (control.type === "select") {
      const option = selectableProviderOptionChoices(control).find(
        (item) => item.id === effort.value,
      );
      // 模型升级后失效的强度直接跳过，避免悄悄升档或降档。
      if (!option) return null;
      effortLabel = option.label;
    } else {
      if (typeof effort.value !== "boolean") return null;
      effortLabel = effort.value;
    }
  }
  return { preset, entry, effort, effortLabel, name: model.name };
}

export type ResolvedModelPreset = NonNullable<ReturnType<typeof resolveModelPreset>>;

export function availableModelPresets(input: {
  readonly presets: readonly ModelPreset[];
  readonly entries: readonly ProviderInstanceEntry[];
  readonly catalog: PresetCatalog;
  readonly lockedProvider: ProviderDriverKind | null;
  readonly lockedInstanceId: ProviderInstanceId | null | undefined;
  readonly lockedContinuationGroupKey: string | null;
  readonly disabledReason: (instanceId: ProviderInstanceId, model: string) => string | null;
}): ResolvedModelPreset[] {
  const unique = new Set<string>();
  const result: ResolvedModelPreset[] = [];
  for (const preset of input.presets) {
    if (!preset.enabled) continue;
    const entry = input.entries.find((item) => item.instanceId === preset.instanceId);
    if (
      !entry ||
      (input.lockedProvider && input.lockedProvider !== entry.driverKind) ||
      (input.lockedContinuationGroupKey &&
        input.lockedContinuationGroupKey !== entry.continuationGroupKey) ||
      (input.lockedProvider === "antigravity" &&
        input.lockedInstanceId &&
        !input.lockedContinuationGroupKey &&
        input.lockedInstanceId !== entry.instanceId) ||
      input.disabledReason(entry.instanceId, preset.model)
    )
      continue;
    const item = resolveModelPreset(preset, entry, input.catalog);
    if (!item) continue;
    const key = JSON.stringify([
      entry.instanceId,
      preset.model,
      item.effort?.id,
      item.effort?.value,
    ]);
    if (unique.has(key)) continue;
    unique.add(key);
    result.push(item);
  }
  return result;
}

export function matchesModelPreset(item: ResolvedModelPreset, selection: ModelSelection): boolean {
  if (item.entry.instanceId !== selection.instanceId || item.preset.model !== selection.model)
    return false;
  if (!item.effort) return true;
  const descriptor = presetEffortControl(item.entry, selection.model, selection);
  return getProviderOptionCurrentValue(descriptor, selection) === item.effort.value;
}

export function stepModelPreset(
  items: readonly ResolvedModelPreset[],
  selection: ModelSelection,
  direction: 1 | -1,
) {
  const current = items.findIndex((entry) => matchesModelPreset(entry, selection));
  if (current < 0) return direction === 1 ? items[0] : items.at(-1);
  return items[(current + direction + items.length) % items.length];
}

/** 仅覆盖预设指定的推理强度。其他选项来自同一实例的同一模型。 */
export function presetModelSelection(
  item: ResolvedModelPreset,
  previous?: ModelSelection,
): ModelSelection {
  const { preset, effort } = item;
  const options =
    previous?.instanceId === preset.instanceId && previous.model === preset.model
      ? (previous.options?.filter((option) => option.id !== effort?.id) ?? [])
      : [];
  return createModelSelection(
    preset.instanceId,
    preset.model,
    effort ? [...options, effort] : options,
  );
}

export function modelPresetDirection(
  event: Pick<
    KeyboardEvent,
    "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "isComposing" | "defaultPrevented"
  >,
  shortcut: ModelPresetSettings["shortcut"],
): 1 | -1 | null {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    shortcut === "off" ||
    !event.ctrlKey ||
    event.metaKey ||
    event.altKey !== (shortcut === "ctrl-alt") ||
    event.shiftKey !== (shortcut === "ctrl-shift")
  )
    return null;
  return event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : null;
}

export const MODEL_PRESET_SHORTCUTS = {
  ctrl: "Ctrl + ← / →",
  "ctrl-alt": "Ctrl + Alt + ← / →",
  "ctrl-shift": "Ctrl + Shift + ← / →",
};
