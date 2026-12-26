import type { TextGenerationFailureReason } from "@t3tools/contracts/git";
import { msg } from "gt-react";
import type { MessageResolver } from "../../i18n/messages";

export function textGenerationFailureMessage(
  resolve: MessageResolver,
  reason: TextGenerationFailureReason | undefined,
  fallback: string,
) {
  switch (reason) {
    case "usageLimit":
      return resolve(msg("The selected model has reached its usage limit."));
    case "modelUnavailable":
      return resolve(msg("The selected model is unavailable. Check your model settings."));
    case "timeout":
      return resolve(msg("The model request timed out. Try again."));
    case "invalidOutput":
      return resolve(msg("The model returned an invalid result. Try again."));
    default:
      return fallback;
  }
}
