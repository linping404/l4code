import { type EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ModelSelection } from "@t3tools/contracts/modelSelection";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, LayersIcon, Settings2Icon } from "lucide-react";
import { type KeyboardEvent as ReactKeyboardEvent, useState } from "react";
import {
  type ComposerThreadTarget,
  composerTargetKey,
  useComposerDraftStore,
} from "../../composerDraftStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";
import { getAntigravitySendBlockReason } from "../ChatView.logic";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { ComposerBanner } from "./ComposerBanner";
import { composerFloatingLayerProps } from "./composerEventScope";
import {
  availableModelPresets,
  matchesModelPreset,
  MODEL_PRESET_SHORTCUTS,
  modelPresetDirection,
  presetModelSelection,
  type ResolvedModelPreset,
  stepModelPreset,
  useModelPresets,
} from "./modelPresets";

function PresetLabel({ item }: { item: ResolvedModelPreset }) {
  const gt = useGT();
  const effort =
    typeof item.effortLabel === "boolean"
      ? item.effortLabel
        ? gt`Thinking on`
        : gt`Thinking off`
      : item.effortLabel;
  return (
    <span className="min-w-0 truncate">
      {item.entry.displayName} · {item.name}
      {effort ? ` · ${effort}` : ""}
    </span>
  );
}

function PresetMenu(props: {
  environmentId: EnvironmentId;
  selection: ModelSelection;
  items: readonly ResolvedModelPreset[];
  onPick: (item: ResolvedModelPreset) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const gt = useGT();
  const { settings, group, save } = useModelPresets(props.environmentId);
  const edit = () => {
    props.onClose();
    void navigate({
      to: "/settings/providers",
      search: { environmentId: props.environmentId },
      hash: "model-presets",
    });
  };
  return (
    <Menu>
      <MenuTrigger render={<Button type="button" variant="ghost-muted" size="compact" />}>
        <LayersIcon />
        <T>Presets</T>
      </MenuTrigger>
      <MenuPopup side="top" align="start" {...composerFloatingLayerProps}>
        {settings.groups.length > 1 ? (
          <>
            {settings.groups.map((option) => (
              <MenuItem
                key={option.id}
                onClick={() => save({ ...settings, activeGroupId: option.id })}
              >
                {option.id === group.id ? <CheckIcon /> : <LayersIcon />}
                {option.name.trim() || gt`Default group`}
              </MenuItem>
            ))}
            <MenuSeparator />
          </>
        ) : null}
        {props.items.map((item) => (
          <MenuItem
            key={item.preset.id}
            onClick={() => {
              props.onPick(item);
              props.onClose();
            }}
          >
            <PresetLabel item={item} />
            {matchesModelPreset(item, props.selection) ? <CheckIcon /> : null}
          </MenuItem>
        ))}
        {props.items.length ? <MenuSeparator /> : null}
        <MenuItem onClick={edit}>
          <Settings2Icon />
          <T>Edit model presets</T>
          {settings.shortcut !== "off" ? (
            <span className="ms-auto ps-2 text-xs text-muted-foreground">
              {MODEL_PRESET_SHORTCUTS[settings.shortcut]}
            </span>
          ) : null}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function useComposerModelPresets(
  input: Omit<Parameters<typeof availableModelPresets>[0], "presets"> & {
    readonly environmentId: EnvironmentId;
    readonly target: ComposerThreadTarget;
    readonly canPick: boolean;
    readonly canStep: boolean;
    readonly pickerOpen: boolean;
    readonly toggleFast: (() => void) | null;
    readonly selection: ModelSelection;
    readonly explicit: boolean;
    readonly threadStarted: boolean;
    readonly setPickerOpen: (open: boolean) => void;
  },
) {
  const { settings, group } = useModelPresets(input.environmentId);
  const m = useMessages();
  const gt = useGT();
  const key = composerTargetKey(input.target);
  const [notice, setNotice] = useState<{ key: string; presetId: string } | null>(null);
  const items = input.canPick
    ? availableModelPresets({
        presets: group.presets,
        entries: input.entries,
        catalog: input.catalog,
        lockedProvider: input.lockedProvider,
        lockedInstanceId: input.lockedInstanceId,
        lockedContinuationGroupKey: input.lockedContinuationGroupKey,
        disabledReason: input.disabledReason,
      }).filter((item) => !getAntigravitySendBlockReason(item.entry.snapshot, item.preset.model, m))
    : [];
  const pick = useStableCallback((item: ResolvedModelPreset) => {
    if (!input.canPick) return;
    const store = useComposerDraftStore.getState();
    const { instanceId, model } = item.preset;
    const previous =
      input.selection.instanceId === instanceId && input.selection.model === model
        ? input.selection
        : store.getComposerDraft(input.target)?.modelSelectionByProvider[instanceId];
    // 切换时只更新本会话的下一条草稿。实际交接由原生发送流程处理。
    store.setModelSelection(input.target, presetModelSelection(item, previous), {
      explicit: true,
      replaceOptions: true,
    });
    setNotice({ key, presetId: item.preset.id });
  });
  const onKeyDownCapture = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (
      !input.canPick ||
      !input.canStep ||
      !event.ctrlKey ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      !isElementOfAnyWindow(event.target) ||
      !event.target.closest(
        input.pickerOpen
          ? "[data-composer-speed]"
          : '[data-testid="composer-editor"], [data-chat-provider-model-picker]',
      )
    )
      return;
    if (event.key === "ArrowUp" && !event.altKey && !event.shiftKey && !event.metaKey) {
      if (!input.toggleFast) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) input.toggleFast();
      return;
    }
    const direction = modelPresetDirection(event.nativeEvent, settings.shortcut);
    if (!direction) return;
    const next = stepModelPreset(items, input.selection, direction);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      pick(next);
      if (input.pickerOpen) input.setPickerOpen(false);
    }
  };
  const shown =
    input.explicit && notice?.key === key
      ? items.find(
          (item) => item.preset.id === notice.presetId && matchesModelPreset(item, input.selection),
        )
      : null;
  const handoff = input.threadStarted && input.selection.instanceId !== input.lockedInstanceId;
  const close = useStableCallback(() => input.setPickerOpen(false));
  return {
    onKeyDownCapture,
    menu: input.canPick ? (
      <PresetMenu
        environmentId={input.environmentId}
        selection={input.selection}
        items={items}
        onPick={pick}
        onClose={close}
      />
    ) : null,
    notice: shown ? (
      <ComposerBanner.Attachment>
        <ComposerBanner.Root role="status">
          <ComposerBanner.Row>
            <ComposerBanner.Icon>
              <LayersIcon />
            </ComposerBanner.Icon>
            <ComposerBanner.Content>
              <T>Next message</T> · <PresetLabel item={shown} />
            </ComposerBanner.Content>
            <ComposerBanner.Actions>
              <ComposerBanner.Dismiss
                type="button"
                aria-label={gt`Dismiss preset notice`}
                onClick={() => setNotice(null)}
              />
            </ComposerBanner.Actions>
          </ComposerBanner.Row>
          {handoff ? (
            <ComposerBanner.Body className="pb-1 text-muted-foreground">
              <T>Switching providers on send. Some history may not transfer.</T>
            </ComposerBanner.Body>
          ) : null}
        </ComposerBanner.Root>
      </ComposerBanner.Attachment>
    ) : null,
  };
}
