import { IS_DIY_DESKTOP } from "../branding";
import { initializeDiyEnhancement } from "../components/chat/draftClarificationService";
import { initializeDiyModelPresets } from "../components/chat/modelPresets";
import {
  ensureClientSettingsHydrated,
  getClientSettings,
  persistClientSettingsUpdate,
} from "../hooks/useSettings";

export async function completeOnboarding(): Promise<void> {
  await ensureClientSettingsHydrated();
  const initializeDiy = IS_DIY_DESKTOP && !getClientSettings().onboardingCompletedAt;
  const onboardingCompletedAt = new Date().toISOString();
  await persistClientSettingsUpdate((current) => ({ ...current, onboardingCompletedAt }));
  if (initializeDiy) {
    try {
      const host = await window.desktopBridge?.getHostEnvironmentId?.();
      if (host) {
        initializeDiyEnhancement(host);
        initializeDiyModelPresets(host);
      }
    } catch {
      // 无法确认本机环境或读取已有偏好时，不阻塞首次引导。
      console.warn("Could not initialize local L4 Code preferences.");
    }
  }
}
