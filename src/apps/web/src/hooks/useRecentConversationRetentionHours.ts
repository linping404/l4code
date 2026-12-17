import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export const DEFAULT_RECENT_CONVERSATION_RETENTION_HOURS = 8;
export const MIN_RECENT_CONVERSATION_RETENTION_HOURS = 1;
export const MAX_RECENT_CONVERSATION_RETENTION_HOURS = 168;

const recentConversationRetentionHours = Schema.Int.check(
  Schema.isBetween({
    minimum: MIN_RECENT_CONVERSATION_RETENTION_HOURS,
    maximum: MAX_RECENT_CONVERSATION_RETENTION_HOURS,
  }),
);

export function useRecentConversationRetentionHours() {
  return useLocalStorage(
    "t3code:recent-conversation-retention-hours",
    DEFAULT_RECENT_CONVERSATION_RETENTION_HOURS,
    recentConversationRetentionHours,
  );
}
