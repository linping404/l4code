import { selectableProviderOptionChoices } from "@t3tools/client-runtime/model-traits";
import { ANTIGRAVITY_DEFAULT_MODEL } from "@t3tools/contracts/model";
import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ServerProvider } from "@t3tools/contracts/server";
import { type UnifiedSettings } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { randomUUID } from "../../lib/utils";
import { getCustomModelOptionsByInstance } from "../../modelSelection";
import {
  isProviderInstancePickerReady,
  providerInstanceEntriesFor,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import {
  defaultPresetEffort,
  MODEL_PRESET_SHORTCUTS,
  type ModelPreset,
  type ModelPresetGroup,
  type ModelPresetSettings as PresetPreferences,
  type PresetCatalog,
  presetEffortControl,
  resolveModelPreset,
  useModelPresets,
} from "../chat/modelPresets";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

function PresetEffortPicker(props: {
  entry: ProviderInstanceEntry;
  preset: ModelPreset;
  update: (preset: ModelPreset) => void;
}) {
  const gt = useGT();
  const { entry, preset, update } = props;
  const control = presetEffortControl(entry, preset.model);
  if (!control) return null;
  const chosen = preset.effort ?? defaultPresetEffort(entry, preset.model);
  const choices =
    control.type === "select"
      ? selectableProviderOptionChoices(control).map((option) => ({
          label: option.label,
          value: option.id,
        }))
      : [
          { label: gt`On`, value: true },
          { label: gt`Off`, value: false },
        ];
  const label = choices.find((option) => option.value === chosen?.value)?.label;
  return (
    <Select
      value={chosen ? String(chosen.value) : null}
      onValueChange={(next) => {
        const option = choices.find((item) => String(item.value) === next);
        if (option) update({ ...preset, effort: { id: control.id, value: option.value } });
      }}
    >
      <SelectTrigger size="compact" variant="ghost" aria-label={control.label}>
        <SelectValue>{label ?? gt`Default`}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {choices.map((option) => (
          <SelectItem key={String(option.value)} value={String(option.value)}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function PresetRow(props: {
  environmentId: EnvironmentId;
  entries: readonly ProviderInstanceEntry[];
  catalog: PresetCatalog;
  group: ModelPresetGroup;
  preset: ModelPreset;
  index: number;
  onChange: (group: ModelPresetGroup) => void;
}) {
  const gt = useGT();
  const { preset, group, index, entries, catalog, onChange } = props;
  const entry = entries.find((item) => item.instanceId === preset.instanceId);
  const available = resolveModelPreset(preset, entry, catalog);
  const update = (next: ModelPreset) =>
    onChange({ ...group, presets: group.presets.with(index, next) });
  const move = (direction: 1 | -1) => {
    const other = group.presets[index + direction];
    if (!other) return;
    onChange({
      ...group,
      presets: group.presets.with(index, other).with(index + direction, preset),
    });
  };
  const position = index + 1;
  return (
    <div className="flex flex-wrap items-center gap-1 px-3 py-2 sm:px-4">
      <Switch
        size="sm"
        aria-label={gt`Enable preset ${{ position }}`}
        checked={preset.enabled}
        onCheckedChange={(enabled) => update({ ...preset, enabled })}
      />
      <span className="w-5 text-center text-xs text-muted-foreground tabular-nums">{position}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        <ProviderModelPicker
          environmentId={props.environmentId}
          lockedProvider={null}
          instanceEntries={entries}
          activeInstanceId={preset.instanceId}
          model={preset.model}
          modelOptionsByInstance={catalog}
          triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
          {...(!available ? { triggerLabel: preset.model } : {})}
          triggerAriaLabel={gt`Model for preset ${{ position }}`}
          onInstanceModelChange={(instanceId, model) => {
            const nextEntry = entries.find((item) => item.instanceId === instanceId);
            if (!nextEntry) return;
            update({ ...preset, instanceId, model, effort: defaultPresetEffort(nextEntry, model) });
          }}
        />
        {entry ? <PresetEffortPicker entry={entry} preset={preset} update={update} /> : null}
        <span className="max-w-52 truncate text-xs text-muted-foreground">
          {entry?.displayName ?? preset.instanceId}
        </span>
        {!available ? (
          <span className="text-xs text-warning">
            <T>Unavailable · skipped</T>
          </span>
        ) : null}
      </div>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Move preset up`}
        disabled={!index}
        onClick={() => move(-1)}
      >
        <ArrowUpIcon />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Move preset down`}
        disabled={index === group.presets.length - 1}
        onClick={() => move(1)}
      >
        <ArrowDownIcon />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Remove preset`}
        onClick={() =>
          onChange({ ...group, presets: group.presets.filter((item) => item.id !== preset.id) })
        }
      >
        <XIcon />
      </Button>
    </div>
  );
}

export function ModelPresetSettings(props: {
  environmentId: EnvironmentId;
  settings: UnifiedSettings;
  providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { settings, group, save } = useModelPresets(props.environmentId);
  const entries = providerInstanceEntriesFor(props.providers, props.settings, null);
  const catalog = getCustomModelOptionsByInstance(props.settings, props.providers);
  const defaultEntry = entries.find(
    (entry) =>
      isProviderInstancePickerReady(entry) &&
      catalog
        .get(entry.instanceId)
        ?.some((option) => !option.isUnavailable && option.slug !== ANTIGRAVITY_DEFAULT_MODEL),
  );
  const defaultModel =
    defaultEntry &&
    catalog
      .get(defaultEntry.instanceId)
      ?.find((option) => !option.isUnavailable && option.slug !== ANTIGRAVITY_DEFAULT_MODEL);
  function updateGroup(next: ModelPresetGroup) {
    const groups = settings.groups.length ? settings.groups : [group];
    save({ ...settings, groups: groups.map((item) => (item.id === next.id ? next : item)) });
  }
  function addPreset() {
    if (!defaultEntry || !defaultModel) return;
    const last = group.presets.at(-1);
    const template =
      last &&
      resolveModelPreset(
        last,
        entries.find((entry) => entry.instanceId === last.instanceId),
        catalog,
      )
        ? last
        : {
            instanceId: defaultEntry.instanceId,
            model: defaultModel.slug,
            effort: defaultPresetEffort(defaultEntry, defaultModel.slug),
          };
    updateGroup({
      ...group,
      presets: [...group.presets, { ...template, id: randomUUID(), enabled: true }],
    });
  }
  const groupLabel = (item: ModelPresetGroup) => item.name.trim() || gt`Default group`;
  const shortcutLabel = (value: PresetPreferences["shortcut"]) =>
    value === "off" ? gt`Off` : MODEL_PRESET_SHORTCUTS[value];
  return (
    <SettingsSection
      {...setting("model-presets")}
      description={gt`Order presets from low to high. Switching presets keeps your draft and cursor position. Saved on this device for this environment.`}
      headerAction={
        <Select<PresetPreferences["shortcut"]>
          value={settings.shortcut}
          onValueChange={(shortcut) => {
            if (shortcut) save({ ...settings, shortcut });
          }}
        >
          <SelectTrigger size="sm" aria-label={gt`Preset shortcut`}>
            <SelectValue>{shortcutLabel(settings.shortcut)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end">
            {(["ctrl", "ctrl-alt", "ctrl-shift", "off"] as const).map((choice) => (
              <SelectItem key={choice} value={choice}>
                {shortcutLabel(choice)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      }
    >
      <SettingsRow
        title={gt`Active preset group`}
        control={
          <div className="flex flex-wrap items-center gap-1">
            {settings.groups.length > 1 ? (
              <Select
                value={group.id}
                onValueChange={(activeGroupId) => {
                  if (activeGroupId) save({ ...settings, activeGroupId });
                }}
              >
                <SelectTrigger size="sm" aria-label={gt`Active preset group`}>
                  <SelectValue>{groupLabel(group)}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end">
                  {settings.groups.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {groupLabel(item)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            ) : null}
            <div className="w-36">
              <Input
                size="sm"
                aria-label={gt`Group name`}
                placeholder={gt`Default group`}
                maxLength={50}
                value={group.name}
                onValueChange={(name) => updateGroup({ ...group, name })}
              />
            </div>
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-label={gt`Add group`}
              title={gt`Add group`}
              onClick={() => {
                const next = {
                  id: randomUUID(),
                  name: gt`Group ${{ number: settings.groups.length + 1 }}`,
                  presets: [],
                };
                save({ ...settings, activeGroupId: next.id, groups: [...settings.groups, next] });
              }}
            >
              <PlusIcon />
            </Button>
            {settings.groups.length > 1 ? (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Delete empty group`}
                title={gt`Delete empty group`}
                disabled={group.presets.length > 0}
                onClick={() => {
                  const groups = settings.groups.filter((item) => item.id !== group.id);
                  if (groups[0]) save({ ...settings, activeGroupId: groups[0].id, groups });
                }}
              >
                <Trash2Icon />
              </Button>
            ) : null}
          </div>
        }
      />
      {group.presets.map((preset, index) => (
        <PresetRow
          key={preset.id}
          group={group}
          environmentId={props.environmentId}
          preset={preset}
          entries={entries}
          catalog={catalog}
          index={index}
          onChange={updateGroup}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
        <Button variant="ghost" size="sm" onClick={addPreset} disabled={!defaultModel}>
          <PlusIcon />
          <T>Add preset</T>
        </Button>
        {!defaultModel ? (
          <span className="text-xs text-muted-foreground">
            <T>Connect a provider to add presets.</T>
          </span>
        ) : null}
      </div>
    </SettingsSection>
  );
}
