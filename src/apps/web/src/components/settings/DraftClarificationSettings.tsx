import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import { useGT } from "gt-react";
import { getTextGenerationModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import type { useTextGenerationTargets } from "../../textGenerators";
import { useClarificationSettings } from "../chat/draftClarificationService";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { TraitsPicker } from "../chat/TraitsPicker";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedModelDisabledReason } from "./useScopedModelAvailability";
import { useScopedSettings } from "./useScopedSettings";

export function DraftClarificationSettings({
  environmentId,
  targets,
}: {
  environmentId: EnvironmentId;
  targets: ReturnType<typeof useTextGenerationTargets>;
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const settings = useScopedSettings();
  const [config, update] = useClarificationSettings(environmentId);
  const selection = config.model ?? settings.textGenerationModelSelection;
  const save = (model: typeof selection) => update({ ...config, model });
  const modes = { off: gt`Off`, manual: gt`Manual`, auto: gt`Automatic` };
  const disabled = useScopedModelDisabledReason(
    "textGenerationModelSelection",
    settings,
    targets.entries,
  );
  const entry = targets.entries.find((e) => e.instanceId === selection.instanceId);
  const activeId = selection.instanceId;
  return (
    <>
      <SettingsRow
        devicePreference
        {...setting("draft-clarification")}
        description={gt`Click the stars to enhance a draft, or get suggestions automatically when you pause typing. Both modes send draft text and up to four recent prompts to the enhancement model.`}
        control={
          <Select
            value={config.mode}
            onValueChange={(mode) => {
              if (mode === "off" || mode === "manual" || mode === "auto")
                update({ ...config, mode, model: mode === "auto" ? selection : config.model });
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Prompt enhancement`}>
              <SelectValue>{modes[config.mode]}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end">
              {(["off", "manual", "auto"] as const).map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {modes[mode]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      {config.mode !== "off" ? (
        <>
          <SettingsRow
            diy
            devicePreference
            title={gt`Enhancement model`}
            control={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <ProviderModelPicker
                  environmentId={environmentId}
                  activeInstanceId={activeId}
                  model={selection.model}
                  lockedProvider={null}
                  instanceEntries={targets.entries}
                  modelOptionsByInstance={getTextGenerationModelOptionsByInstance(
                    settings,
                    targets.providers,
                    selection.instanceId,
                    selection.model,
                  )}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  triggerAriaLabel={gt`Enhancement model`}
                  {...(!entry ? { triggerLabel: selection.model } : {})}
                  getModelDisabledReason={disabled}
                  onInstanceModelChange={(id, model) => {
                    if (!disabled(id, model)) save(pickModelSelection(selection, id, model));
                  }}
                />
                {entry ? (
                  <TraitsPicker
                    provider={entry.driverKind}
                    models={entry.models}
                    model={selection.model}
                    modelOptions={selection.options ?? []}
                    allowPromptInjectedEffort={false}
                    includePlanAgent={selectsPlanAgent(selection.options)}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onModelOptionsChange={(options) =>
                      save(createModelSelection(selection.instanceId, selection.model, options))
                    }
                  />
                ) : null}
              </div>
            }
          />
          {config.mode === "auto" ? (
            <SettingsRow
              diy
              devicePreference
              title={gt`Pause before enhancing`}
              control={
                <Select
                  value={String(config.delay)}
                  onValueChange={(value) => {
                    if (value) update({ ...config, delay: Number(value), customDelay: true });
                  }}
                >
                  <SelectTrigger size="sm" aria-label={gt`Pause before enhancing`}>
                    <SelectValue>{config.delay / 1000} s</SelectValue>
                  </SelectTrigger>
                  <SelectPopup align="end">
                    {[500, 1000, 1500, 2000, 3000, 5000, 10000].map((ms) => (
                      <SelectItem key={ms} value={String(ms)}>
                        {ms / 1000} s
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              }
            />
          ) : null}
          <SettingsRow diy devicePreference title={gt`Enhancement preferences`}>
            <div className="mt-2 max-w-2xl pb-3">
              <Textarea
                key={environmentId}
                rows={2}
                maxLength={800}
                aria-label={gt`Enhancement preferences`}
                placeholder={gt`For example, keep my wording and only flag missing constraints.`}
                defaultValue={config.preferences}
                onBlur={(event) => {
                  const preferences = event.currentTarget.value.trim();
                  if (preferences !== config.preferences) update({ ...config, preferences });
                }}
              />
            </div>
          </SettingsRow>
        </>
      ) : null}
    </>
  );
}
