import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { DEFAULT_THREAD_TOPIC_INSTRUCTIONS } from "@t3tools/shared/threadTopics";
import { useGT } from "gt-react";
import { useRef } from "react";
import { getTextGenerationModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { useTextGenerationTargets } from "../../textGenerators";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Textarea } from "../ui/textarea";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingResetButton,
  SettingsRow,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function ThreadTopicSettings({
  choices,
  inherited,
}: {
  readonly choices: ReturnType<typeof useTextGenerationTargets>;
  readonly inherited: ModelSelection;
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const update = useUpdateScopedSettings();
  const { environment, connectedEnvironments, targets } = useSettingsScope();
  const environmentId = environment?.environmentId ?? null;
  const model = settings.threadTopicModelSelection ?? inherited;
  const entry = choices.entries.find((e) => e.instanceId === model.instanceId);
  const disabled = useScopedModelDisabledReason(
    "threadTopicModelSelection",
    settings,
    choices.entries,
  );
  const mixed = useScopedSettingsMixed(["threadTopicModelSelection"]);
  const mixedInstructions = useScopedSettingsMixed(["threadTopicInstructions"]);
  const edited = useRef(false);
  const instructions = settings.threadTopicInstructions;
  if (
    !connectedEnvironments.length ||
    !connectedEnvironments.every((e) => e.serverConfig?.environment.capabilities.threadTopics)
  )
    return null;
  return (
    <>
      <SettingsRow
        serverScoped
        {...setting("thread-topics")}
        settingKeys={["threadTopicsEnabled"]}
        description={gt`After each turn, send the topic list and recent message excerpts to a separate model. Each request may use your quota. Opening a thread makes no request.`}
        control={
          <ScopedSwitch
            settingKeys={["threadTopicsEnabled"]}
            checked={settings.threadTopicsEnabled}
            aria-label={gt`AI conversation topics`}
            onCheckedChange={(on) => update({ threadTopicsEnabled: Boolean(on) })}
          />
        }
      />
      <SettingsRow
        serverScoped
        {...setting("auto-update-thread-title")}
        settingKeys={["autoUpdateThreadTitle"]}
        description={gt`Uses AI conversation topics to review the title when the focus changes. Manual titles are preserved. Reviews may use your quota.`}
        control={
          <ScopedSwitch
            settingKeys={["autoUpdateThreadTitle"]}
            checked={settings.autoUpdateThreadTitle}
            aria-label={gt`Automatically update thread titles`}
            onCheckedChange={(on) => update({ autoUpdateThreadTitle: Boolean(on) })}
          />
        }
      />
      <SettingsRow
        serverScoped
        {...setting("thread-topic-model")}
        settingKeys={["threadTopicModelSelection"]}
        description={
          settings.threadTopicModelSelection || mixed
            ? gt`Only used for conversation topics. Reset to follow the text generation model.`
            : gt`Follows the text generation model.`
        }
        resetAction={
          settings.threadTopicModelSelection || mixed ? (
            <SettingResetButton
              ariaLabel={gt`Reset topic model`}
              onClick={() => update({ threadTopicModelSelection: null })}
            />
          ) : null
        }
        control={
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <ProviderModelPicker
              environmentId={environmentId}
              activeInstanceId={model.instanceId}
              model={model.model}
              lockedProvider={null}
              instanceEntries={choices.entries}
              modelOptionsByInstance={getTextGenerationModelOptionsByInstance(
                settings,
                choices.providers,
                model.instanceId,
                model.model,
              )}
              triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
              triggerAriaLabel={gt`Topic model`}
              {...(mixed ? { triggerLabel: gt`Mixed` } : {})}
              getModelDisabledReason={disabled}
              onInstanceModelChange={(id, name) => {
                if (!disabled(id, name))
                  update({
                    threadTopicModelSelection: pickModelSelection(mixed ? null : model, id, name),
                  });
              }}
            />
            {entry && !mixed ? (
              <TraitsPicker
                provider={entry.driverKind}
                models={entry.models}
                model={model.model}
                modelOptions={model.options ?? []}
                allowPromptInjectedEffort={false}
                includePlanAgent={selectsPlanAgent(model.options)}
                triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                onModelOptionsChange={(options) =>
                  update({
                    threadTopicModelSelection: createModelSelection(
                      model.instanceId,
                      model.model,
                      options,
                    ),
                  })
                }
              />
            ) : null}
          </div>
        }
      />
      <SettingsRow
        serverScoped
        {...setting("thread-topic-instructions")}
        settingKeys={["threadTopicInstructions"]}
        description={gt`Edit how turns are grouped and named. Clear to restore the default. Reorganize topics to apply changes to earlier turns.`}
        resetAction={
          instructions || mixedInstructions ? (
            <SettingResetButton
              ariaLabel={gt`Reset topic instructions`}
              onClick={() => update({ threadTopicInstructions: "" })}
            />
          ) : null
        }
      >
        <div className="mt-3 max-w-2xl pb-3.5">
          <Textarea
            rows={5}
            key={JSON.stringify([
              targets.map((t) => [t.environmentId, t.projectId]),
              mixedInstructions,
              instructions,
            ])}
            aria-label={gt`Topic instructions`}
            defaultValue={
              mixedInstructions ? "" : instructions || DEFAULT_THREAD_TOPIC_INSTRUCTIONS
            }
            placeholder={
              mixedInstructions
                ? gt`Mixed. Enter instructions to apply to all selected targets.`
                : DEFAULT_THREAD_TOPIC_INSTRUCTIONS
            }
            onChange={() => {
              edited.current = true;
            }}
            onBlur={(event) => {
              if (!edited.current) return;
              edited.current = false;
              const value = event.currentTarget.value.trim();
              const next = value === DEFAULT_THREAD_TOPIC_INSTRUCTIONS ? "" : value;
              if (mixedInstructions || next !== instructions)
                update({ threadTopicInstructions: next });
              if (!next) event.currentTarget.value = DEFAULT_THREAD_TOPIC_INSTRUCTIONS;
            }}
          />
        </div>
      </SettingsRow>
    </>
  );
}
