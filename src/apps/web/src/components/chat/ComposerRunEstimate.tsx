import { toServerClock } from "@t3tools/client-runtime/clock";
import type {
  EnvironmentThreadShell,
  ThreadStructure,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, RunId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { TimerIcon } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { useNowSecond } from "../../hooks/useNowSecond";
import { estimateThreadRun, estimateVisible, type DurationEstimate } from "./runEstimate.logic";

export function ComposerRunEstimate({
  shell,
  thread,
  rows,
  id,
}: {
  readonly shell: EnvironmentThreadShell;
  readonly thread: ThreadStructure;
  readonly rows: readonly ThreadStructureVisibleTurnItem[];
  readonly id: RunId;
}) {
  const estimate = estimateThreadRun(shell, thread, rows, id);
  return estimate ? <EstimateText environmentId={shell.environmentId} estimate={estimate} /> : null;
}

function EstimateText({
  environmentId,
  estimate,
}: {
  readonly environmentId: EnvironmentId;
  readonly estimate: DurationEstimate & { readonly start: number };
}) {
  const gt = useGT();
  const elapsed = toServerClock(environmentId, useNowSecond()) - estimate.start;
  if (!estimateVisible(estimate, elapsed)) return null;
  const { low, high, samples } = estimate;
  const text =
    low === 0
      ? gt`Likely within 30 seconds`
      : low >= 120
        ? gt`About ${{ low: low / 60 }}–${{ high: high / 60 }} min total`
        : gt`About ${{ low }}–${{ high }} s total`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            data-composer-estimate
            className="mb-1.5 flex w-fit items-center gap-1.5 px-3 text-2xs text-muted-foreground"
          />
        }
      >
        <TimerIcon className="size-3" aria-hidden />
        {text}
      </TooltipTrigger>
      <TooltipPopup>{gt`Based on ${{ samples }} similar turns in this conversation with the same model and effort.`}</TooltipPopup>
    </Tooltip>
  );
}
