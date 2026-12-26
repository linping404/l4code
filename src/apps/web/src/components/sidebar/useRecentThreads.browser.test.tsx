import { expect, it, vi } from "vite-plus/test";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { act, render } from "../../../test/render";
import { makeThreadFixture } from "../../test-fixtures";
import { toastManager } from "../ui/toast";
import { useRecentThreads, useRecentPreviewKey } from "./useRecentThreads";

const sent = "2026-01-01T00:00:00.000Z";
const completed = "2026-01-01T00:01:00.000Z";
const thread = {
  ...makeThreadFixture(),
  latestUserAuthoredMessageAt: sent,
  latestRun: {
    runId: RunId.make("run"),
    requestedAt: sent,
    startedAt: sent,
    completedAt: completed,
    status: "completed" as const,
    assistantMessageId: null,
  },
};
const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
function Shelf(props: { open: boolean; read: boolean; now: string }) {
  const recent = useRecentThreads(
    [{ ...thread, lastVisitedAt: props.read ? completed : sent }],
    props.open ? key : null,
    props.now,
  );
  return (
    <button type="button" onClick={() => recent.remove(key)}>
      {recent.threads.length}
    </button>
  );
}

it.each(["会话", "浮层"])("%s 已读离开后才计时，跨重载保留，清空可撤销", async (source) => {
  using stack = new DisposableStack();
  for (const storageKey of [
    "t3code:sidebar:recent-read",
    "t3code:recent-conversation-retention-hours",
  ]) {
    const previous = localStorage.getItem(storageKey);
    localStorage.removeItem(storageKey);
    stack.defer(() =>
      previous === null
        ? localStorage.removeItem(storageKey)
        : localStorage.setItem(storageKey, previous),
    );
  }
  using _focused = vi.spyOn(document, "hasFocus").mockReturnValue(true);
  using add = vi.spyOn(toastManager, "add").mockReturnValue("recent-toast");
  stack.defer(() => {
    vi.useRealTimers();
    useRecentPreviewKey.setState(null);
  });
  function view(hour: number, open: boolean, read = true) {
    const now = new Date(Date.parse("2026-01-04T00:00:00Z") + hour * 3600000);
    vi.setSystemTime(now);
    return <Shelf open={open && source === "会话"} read={read} now={now.toISOString()} />;
  }
  await using screen = await render(view(0, false, false));
  const row = screen.getByRole("button");
  expect(row.element().textContent).toBe("1");
  if (source === "浮层") await act(() => useRecentPreviewKey.setState(key));
  await screen.rerender(view(1, true));
  await screen.rerender(view(11, true));
  expect(row.element().textContent).toBe("1");

  if (source === "浮层") await act(() => useRecentPreviewKey.setState(null));
  await screen.rerender(view(11, false));
  await screen.rerender(null);
  await screen.rerender(view(18, false));
  expect(row.element().textContent).toBe("1");
  await row.click();
  expect(row.element().textContent).toBe("0");
  const undo = add.mock.calls.at(-1)?.[0].actionProps;
  expect(undo?.children).toBe("Undo");
  await act(() => {
    (undo!.onClick as () => void)();
  });
  expect(row.element().textContent).toBe("1");
  await row.click();
  await screen.rerender(view(19, false));
  expect(row.element().textContent).toBe("0");
  await screen.rerender(<Shelf open read now="2026-01-04T19:00:00.000Z" />);
  expect(row.element().textContent).toBe("1");
});
