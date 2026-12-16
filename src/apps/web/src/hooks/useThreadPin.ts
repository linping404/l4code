import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { readThreadShell, readThreadShells } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { createPinOrderReservations } from "./threadPinOrder";

const reservePin = createPinOrderReservations();

export function useThreadPin() {
  const pin = useOrchestrationCommand(threadEnvironment.pin, { reportFailure: false });
  return async (target: ScopedThreadRef, opts: { orderKey?: string | null } = {}) => {
    const key = scopedThreadKey(target);
    ThreadUndo.invalidate("send-pin", key);
    ThreadUndo.invalidate("pin", key);
    // 置顶会清除暂缓状态，历史撤销操作不能覆盖新的位置。
    ThreadUndo.invalidate("settle", key);
    ThreadUndo.invalidate("snooze", key);
    const reservation = opts.orderKey === undefined ? reservePin(readThreadShells()) : null;
    const orderKey = opts.orderKey ?? reservation?.orderKey;
    const result = await pin({
      environmentId: target.environmentId,
      input: { threadId: target.threadId, ...(orderKey != null ? { orderKey } : {}) },
    });
    reservation?.release();
    return result;
  };
}

/** 只跟随用户发出的消息。重连、收到新回复和仅打开会话都没有置顶副作用。 */
export function useStartUserThreadTurn() {
  const start = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const pin = useThreadPin();
  return async (request: Parameters<typeof start>[0]) => {
    const { environmentId, input } = request;
    const target = scopeThreadRef(environmentId, input.threadId);
    if (
      input.message.idleCompaction !== undefined ||
      input.manualContinuationOfRunId !== undefined ||
      readThreadShell(target)?.pinnedAt != null
    ) {
      return start(request);
    }
    // 等待确认期间的手动操作优先。已置顶的会话即便在发送中被取消，也不会重新加入。
    const claim = ThreadUndo.begin("send-pin", scopedThreadKey(target));
    const result = await start(request);
    const shouldPin = result._tag === "Success" && claim.isCurrent();
    claim.finish();
    if (shouldPin && readThreadShell(target)?.pinnedAt == null) {
      // 置顶失败不能把已经送达的消息当成失败重新发送。
      void pin(target).then((outcome) => {
        if (outcome._tag === "Failure" && !isAtomCommandInterrupted(outcome)) {
          toastManager.add(
            stackedThreadToast({ type: "warning", title: m(msg("Failed to pin thread")) }),
          );
        }
      });
    }
    return result;
  };
}
