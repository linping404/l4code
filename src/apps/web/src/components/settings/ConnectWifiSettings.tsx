import type {
  EnvironmentConnectWifiChange,
  EnvironmentConnectWifiState,
} from "@t3tools/contracts/environmentHttp";
import { useState } from "react";
import { T, useGT, useMessages } from "gt-react";

import { wifiBlockMessage } from "@t3tools/client-runtime/t3-connect-state";
import { updateWifi } from "../../cloud/linkEnvironmentAtoms";
import type { CloudLinkTarget } from "@t3tools/client-runtime/cloud-link";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsRow } from "./settingsLayout";

export function ConnectWifiSettings({
  wifi,
  target,
  linked,
  busy,
  refresh,
}: {
  readonly wifi: EnvironmentConnectWifiState;
  readonly target: CloudLinkTarget;
  readonly linked: boolean;
  readonly busy: boolean;
  readonly refresh: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const update = useAtomCommand(updateWifi, { reportFailure: false });
  const enabled = wifi.enabled !== false;
  const title = gt`Only run T3 Connect on Wi-Fi`;
  const stopped = wifi.status === "paused" || wifi.status === "unavailable";
  const save = async (change: EnvironmentConnectWifiChange) => {
    setSaving(true);
    const result = await update({ target, change });
    setFailed(result._tag === "Failure");
    refresh();
    setSaving(false);
  };
  const status = () => {
    if (failed) return gt`Could not update T3 Connect access.`;
    if (!enabled && !stopped) return null;
    if (wifi.status !== "connected") return messages(wifiBlockMessage(wifi.status));
    return wifi.connectorRunning ? (
      <span className="inline-flex items-center gap-1.5 align-middle">
        <span aria-hidden className="size-1.5 rounded-full bg-success" />
        {gt`Wi-Fi connected. The tunnel is running.`}
      </span>
    ) : (
      gt`Wi-Fi connected.`
    );
  };

  return (
    <SettingsRow
      diy
      title={title}
      description={
        enabled
          ? gt`Stops the managed tunnel when Wi-Fi disconnects or Ethernet is connected.`
          : gt`Wi-Fi restriction off. T3 Connect can use any network, including Ethernet.`
      }
      status={status()}
      control={
        <div className="flex items-center gap-3">
          {(linked && enabled) || stopped ? (
            <Button
              size="sm"
              variant="outline"
              disabled={saving || busy}
              onClick={() => void save({ paused: !stopped })}
            >
              {stopped ? <T>Resume</T> : <T>Pause</T>}
            </Button>
          ) : null}
          {wifi.enabled !== undefined ? (
            <Switch
              aria-label={title}
              checked={enabled}
              disabled={saving || busy || wifi.status === "unavailable"}
              onCheckedChange={(value) => void save({ enabled: value })}
            />
          ) : null}
        </div>
      }
    />
  );
}
