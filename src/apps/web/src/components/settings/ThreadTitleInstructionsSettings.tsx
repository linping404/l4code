import { useGT } from "gt-react";
import {
  DEFAULT_THREAD_TITLE_INSTRUCTIONS,
  resolveThreadTitleInstructions,
} from "@t3tools/shared/generatedThreadTitle";
import { useRef } from "react";

import { Textarea } from "../ui/textarea";
import { SettingsRow, SettingResetButton } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

export function ThreadTitleInstructionsSettings() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const { targets } = useSettingsScope();
  const scopeKey = targets.map((target) => `${target.environmentId}:${target.projectId}`).join(",");
  const edited = useRef(false);
  const updateSettings = useUpdateScopedSettings();
  const mixed = useScopedSettingsMixed(["threadTitleInstructions"]);
  const instructions = resolveThreadTitleInstructions(settings.threadTitleInstructions);

  return (
    <SettingsRow
      serverScoped
      settingKeys={["threadTitleInstructions"]}
      {...searchableSetting("thread-title-instructions")}
      description={gt`The model receives the thread creation time in Beijing time. Choose whether and how to show it in new or regenerated titles. Clear to restore the default.`}
      resetAction={
        mixed || settings.threadTitleInstructions !== "" ? (
          <SettingResetButton
            ariaLabel={gt`Reset thread title instructions to default`}
            onClick={() => updateSettings({ threadTitleInstructions: "" })}
          />
        ) : null
      }
    >
      <div className="mt-3 max-w-2xl pb-3.5">
        <Textarea
          key={`${scopeKey}:${mixed}:${settings.threadTitleInstructions}`}
          dir="auto"
          aria-label={gt`Thread title instructions`}
          onChange={() => {
            edited.current = true;
          }}
          rows={5}
          defaultValue={mixed ? "" : instructions}
          placeholder={
            mixed
              ? gt`Mixed. Enter instructions to apply to all selected targets.`
              : DEFAULT_THREAD_TITLE_INSTRUCTIONS
          }
          onBlur={(event) => {
            if (!edited.current) return;
            edited.current = false;
            const value = event.currentTarget.value.trim();
            const next = value === DEFAULT_THREAD_TITLE_INSTRUCTIONS ? "" : value;
            if (mixed || next !== settings.threadTitleInstructions)
              updateSettings({ threadTitleInstructions: next });
            if (!next) event.currentTarget.value = DEFAULT_THREAD_TITLE_INSTRUCTIONS;
          }}
        />
      </div>
    </SettingsRow>
  );
}
