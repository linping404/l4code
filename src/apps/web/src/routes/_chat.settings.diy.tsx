import { createFileRoute } from "@tanstack/react-router";
import { DiySettingsPanel } from "../components/settings/DiySettingsPanel";

export const Route = createFileRoute("/_chat/settings/diy")({ component: DiySettingsPanel });
