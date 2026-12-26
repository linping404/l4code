import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";

import { readThreadShells } from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { createPinOrderReservations } from "./threadPinOrder";

const reservePin = createPinOrderReservations();

export function useThreadPin() {
  const pin = useOrchestrationCommand(threadEnvironment.pin, { reportFailure: false });
  return async (target: ScopedThreadRef, opts: { orderKey?: string | null } = {}) => {
    const key = scopedThreadKey(target);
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

export function useStartUserThreadTurn() {
  return useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
}
