import { pinOrderKeyBetween } from "@t3tools/client-runtime/state/thread-sort";

type PinnedRow = {
  readonly pinnedAt: string | null;
  readonly pinOrderKey: string | null;
};

// 多模型并发首发、整组置顶时，前一个请求的排序键可能还未投影到会话列表。
export function createPinOrderReservations() {
  const pending = new Set<string>();
  return (threads: ReadonlyArray<PinnedRow>) => {
    let lastKey: string | null = null;
    for (const thread of threads) {
      if (
        thread.pinnedAt != null &&
        thread.pinOrderKey != null &&
        (lastKey === null || thread.pinOrderKey > lastKey)
      ) {
        lastKey = thread.pinOrderKey;
      }
    }
    for (const key of pending) {
      if (lastKey === null || key > lastKey) lastKey = key;
    }
    const orderKey = pinOrderKeyBetween(lastKey, null);
    if (orderKey !== null) pending.add(orderKey);
    return {
      orderKey,
      release: () => {
        if (orderKey !== null) pending.delete(orderKey);
      },
    };
  };
}
