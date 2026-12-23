import { DiyIntroduction } from "./DiyBadge";
import { IS_L4_PUBLIC_BUILD } from "@t3tools/contracts/settings";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import {
  DEFAULT_RECENT_CONVERSATION_RETENTION_HOURS,
  MAX_RECENT_CONVERSATION_RETENTION_HOURS,
  MIN_RECENT_CONVERSATION_RETENTION_HOURS,
  useRecentConversationRetentionHours,
} from "../../hooks/useRecentConversationRetentionHours";
import { NumberField, NumberFieldGroup, NumberFieldInput } from "../ui/number-field";
import { commitNumberFieldOnEnter } from "./commitNumberFieldOnEnter";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import {
  SETTINGS_NAV_LABELS,
  settingsForThisPlatform,
  type SettingsSearchItemId,
  useSearchableSetting,
} from "./settingsSearch";
import { useAvailableSettingsSearchItems } from "./useAvailableSettingsSearchItems";
import { useSettingsScope } from "./SettingsScopeContext";

export function DiySettingsPanel() {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const available = settingsForThisPlatform(useAvailableSettingsSearchItems());
  const { scope } = useSettingsScope();
  const machine = scope.environmentIds.length === 1 ? scope.environmentIds[0] : undefined;
  const [retentionHours, setRetentionHours] = useRecentConversationRetentionHours();
  const retentionSetting = setting("recent-thread-read-retention");
  // 使用原设置的定位信息和可用性判断，避免在索引里复制一套配置。
  const shortcuts: ReadonlyArray<{
    id: SettingsSearchItemId;
    title?: string;
    description: string;
  }> = [
    {
      id: "upstream-notifications",
      description: gt`Check GitHub every 6 hours in the background and show new releases in the sidebar.`,
    },
    {
      id: "thread-details-items",
      title: gt`Conversation topics and task progress`,
      description: gt`Choose which cards show topic links, the current step and elapsed time.`,
    },
    {
      id: "model-presets",
      description: gt`Even while typing, use Ctrl + Left or Right to cycle through presets and Ctrl + Up to toggle Fast on supported models.`,
    },
    {
      id: "draft-clarification",
      description: gt`Click the stars to enhance a draft, or get suggestions automatically when you pause typing.`,
    },
    {
      id: "auto-archive-settled-threads",
      description: gt`Archive settled threads after the waiting period. You can restore them from Archived threads.`,
    },
    {
      id: "thread-topics",
      description: gt`Choose a model and instructions for grouping turns by topic.`,
    },
    {
      id: "thread-title-instructions",
      description: gt`Automatic titles use the thread creation time in Beijing. Customize the wording here.`,
    },
    {
      id: "t3-connect",
      title: gt`Only run T3 Connect on Wi-Fi`,
      description: gt`Stops the managed tunnel when Wi-Fi disconnects or Ethernet is connected.`,
    },
  ];
  const features = [
    [
      gt`IP reputation`,
      gt`Click IP at the bottom of the sidebar to check the model endpoint’s egress IP or enable automatic checks.`,
    ],
    [
      gt`Project icon`,
      gt`Projects without an icon get a unique animal emoji on this device. When all 48 are taken, new projects use initials.`,
    ],
    [
      gt`Project notes`,
      gt`Hover over the note icon beside a project to read the note. Move into the text to type. Notes are saved on this device.`,
    ],
    [gt`Reply preview`, gt`Hover over a thread to read its last reply and mark it as read.`],
    [
      gt`Remaining quota`,
      gt`The composer border shows the lowest known remaining limit for the selected account.`,
    ],
    [
      gt`Reply statistics`,
      gt`Check the model, token count, speed and cache hits below a reply when available.`,
    ],
    [
      gt`Time breakdown`,
      gt`Select the duration below a reply to compare model, tool and waiting time.`,
    ],
    [
      gt`Short task estimate`,
      gt`A hint appears above the composer when similar turns suggest a short wait.`,
    ],
    [
      gt`Local HTML files`,
      gt`Click to preview. Ctrl + click opens the system browser. Right-click to edit.`,
    ],
  ];
  return (
    <SettingsPageContainer>
      <p className="text-sm text-muted-foreground">
        <DiyIntroduction />
      </p>
      <SettingsSection id="diy-settings" title={gt`Customize`}>
        <SettingsRow
          {...retentionSetting}
          diy={false}
          devicePreference
          description={gt`Keep read threads in Recent Threads for this many hours after you leave them.`}
          resetAction={
            retentionHours === DEFAULT_RECENT_CONVERSATION_RETENTION_HOURS ? null : (
              <SettingResetButton
                ariaLabel={gt`Reset recent thread read retention`}
                onClick={() => setRetentionHours(DEFAULT_RECENT_CONVERSATION_RETENTION_HOURS)}
              />
            )
          }
          control={
            <div className="w-24">
              <NumberField
                value={retentionHours}
                min={MIN_RECENT_CONVERSATION_RETENTION_HOURS}
                max={MAX_RECENT_CONVERSATION_RETENTION_HOURS}
                format={{ maximumFractionDigits: 0 }}
                size="sm"
                onValueCommitted={(hours) => {
                  if (hours !== null && hours !== retentionHours) setRetentionHours(hours);
                }}
              >
                <NumberFieldGroup>
                  <NumberFieldInput
                    aria-label={retentionSetting.title}
                    onKeyDown={commitNumberFieldOnEnter}
                  />
                </NumberFieldGroup>
              </NumberField>
            </div>
          }
        />
        {shortcuts.map(({ id, title, description }) => {
          if (IS_L4_PUBLIC_BUILD && id === "t3-connect") return null;
          const item = available.find((entry) => entry.id === id);
          const name = title ?? setting(id).title;
          return item ? (
            <Link
              key={id}
              to={item.to}
              search={item.scope === "environment" && machine ? { machine } : true}
              hash={item.targetId ?? id}
              hashScrollIntoView={false}
              state={{ settingsTargetHighlight: true }}
              className="flex items-center gap-3 rounded-xl px-3 py-3 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-4"
            >
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block text-sm font-medium">{name}</span>
                <span className="block text-xs leading-normal text-muted-foreground">
                  {description}
                </span>
              </span>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                {m(SETTINGS_NAV_LABELS[item.to])}
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ) : (
            <SettingsRow
              key={id}
              title={name}
              description={description}
              status={gt`Unavailable in this environment`}
            />
          );
        })}
      </SettingsSection>
      <SettingsSection title={gt`Built-in behavior`}>
        {features.map(([title, description]) => (
          <SettingsRow key={title} title={title} description={description} />
        ))}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
