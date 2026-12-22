import { T, useGT, Var } from "gt-react";
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react";

import { RelativeTime } from "../RelativeTime";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  ReadOnlyComposerBar,
  ReadOnlyComposerLead,
  ReadOnlyComposerStatus,
} from "./ReadOnlyComposerBar";

export function ArchivedThreadBar(props: {
  readonly archivedAt: string | null;
  readonly canOperate: boolean;
  readonly isUnarchiving: boolean;
  readonly onUnarchive: () => void;
}) {
  const gt = useGT();
  const actionButton = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={!props.canOperate || props.isUnarchiving}
      onClick={props.onUnarchive}
    >
      <ArchiveRestoreIcon />
      {props.isUnarchiving ? <T>Unarchiving…</T> : <T>Unarchive and continue</T>}
    </Button>
  );

  return (
    <div data-testid="archived-thread-bar">
      <ReadOnlyComposerBar
        actions={
          props.canOperate ? (
            actionButton
          ) : (
            <SharedTooltipTrigger
              render={<span className="inline-flex shrink-0" />}
              label={gt`This connection cannot change threads.`}
            >
              {actionButton}
            </SharedTooltipTrigger>
          )
        }
      >
        <ReadOnlyComposerLead>
          <ArchiveIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-medium text-foreground">
            <T>Archived thread</T>
          </span>
        </ReadOnlyComposerLead>
        <ReadOnlyComposerStatus>
          {props.archivedAt ? (
            <T>
              Read-only · Archived{" "}
              <Var>
                <RelativeTime timestamp={props.archivedAt} />
              </Var>
            </T>
          ) : (
            <T>Read-only</T>
          )}
        </ReadOnlyComposerStatus>
      </ReadOnlyComposerBar>
    </div>
  );
}
