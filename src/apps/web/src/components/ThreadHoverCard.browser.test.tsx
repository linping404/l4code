import { AuthOrchestrationOperateScope, type AuthSessionState } from "@t3tools/contracts/auth";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, fakeTimers, render } from "../../test/render";
import appCss from "../index.css?inline";
import { environmentSession } from "../state/session";
import {
  environmentThreadDetails,
  environmentThreadShells,
  threadEnvironment,
} from "../state/threads";
import {
  makeStreamingTimelineFixture,
  makeThreadFixture,
  makeThreadProjectionFixture,
} from "../test-fixtures";
import { SidebarReplyPreview } from "./sidebar/SidebarReplyPreview";
import { ThreadHoverCard, ThreadHoverCardTrigger } from "./ThreadHoverCard";
import { SharedTooltipProvider } from "./ui/shared-tooltip";

it("lays a right-to-left thread title out right to left", async () => {
  const title = "إصلاح صفحة تسجيل الدخول في التطبيق";
  await using screen = await render(
    <ThreadHoverCard title={title}>
      <div>details</div>
    </ThreadHoverCard>,
  );

  await expect.element(screen.getByText(title)).toHaveAttribute("dir", "rtl");
});

it.each(["short", "long", "open", "reply", "running"])(
  "keeps completed replies unread in the hover card (%s)",
  async (scenario) => {
    const { threadId, historyRunId, time, visibleTurnItems } = makeStreamingTimelineFixture();
    const thread = makeThreadFixture({
      id: threadId,
      runtime: null,
      latestRun: {
        runId: historyRunId,
        status: "completed",
        assistantMessageId: MessageId.make("history-assistant"),
        requestedAt: time(0),
        startedAt: time(1),
        completedAt: time(4),
      },
      lastVisitedAt: time(1),
      pinnedAt: time(0),
    });
    const projection = makeThreadProjectionFixture();
    const rows = visibleTurnItems
      .filter((row) => row.item.runId === historyRunId)
      .map((row) =>
        scenario === "long" && row.item.type === "assistant_message"
          ? {
              ...row,
              item: { ...row.item, text: "Title\n\n" + "Long paragraph.\n\n".repeat(80) + "Done" },
            }
          : row,
      );
    const run = {
      id: historyRunId,
      threadId,
      ordinal: 1,
      providerInstanceId: thread.providerInstanceId,
      modelSelection: thread.modelSelection,
      providerThreadId: null,
      userMessageId: MessageId.make("history-user"),
      rootNodeId: null,
      activeAttemptId: null,
      status: "completed" as const,
      requestedAt: DateTime.makeUnsafe(time(0)),
      startedAt: DateTime.makeUnsafe(time(1)),
      completedAt: DateTime.makeUnsafe(time(4)),
      checkpointId: null,
      contextHandoffId: null,
    };
    using _source = vi.spyOn(environmentThreadDetails, "quietThreadAtom").mockReturnValue(
      Atom.make({
        environmentId: thread.environmentId,
        projection: { ...projection, runs: [run], visibleTurnItems: rows },
      }),
    );
    using _live = vi
      .spyOn(environmentThreadDetails, "statusAtom")
      .mockReturnValue(Atom.make("live" as const));
    using _error = vi.spyOn(environmentThreadDetails, "errorAtom").mockReturnValue(Atom.make(null));
    using _shell = vi
      .spyOn(environmentThreadShells, "threadShellAtom")
      .mockReturnValue(Atom.make(thread));
    using _rows = vi
      .spyOn(environmentThreadDetails, "timelineVisibleTurnItemsAtom")
      .mockReturnValue(Atom.make(rows));
    using visit = vi
      .spyOn(threadEnvironment.visit, "run")
      .mockReturnValue(Effect.succeed({ sequence: 1 }));
    using _session = vi.spyOn(environmentSession, "sessionStateAtom").mockReturnValue(
      Atom.make(
        AsyncResult.success<AuthSessionState>({
          authenticated: true,
          scopes: ["reply", "running"].includes(scenario) ? [AuthOrchestrationOperateScope] : [],
          auth: {
            policy: "loopback-browser",
            bootstrapMethods: ["one-time-token"],
            sessionMethods: ["browser-session-cookie"],
            sessionCookieName: "test",
          },
        }),
      ),
    );
    const onOpen = vi.fn();
    await using screen = await render(
      <SharedTooltipProvider>
        <style>{appCss}</style>
        <input aria-label="Composer" defaultValue="Original draft" />
        <ThreadHoverCardTrigger
          showReply
          render={<button type="button">Preview</button>}
          card={
            <SidebarReplyPreview
              thread={thread}
              cwd={undefined}
              title="Review"
              activity={scenario === "running" ? <div>Running command</div> : null}
              onOpen={onOpen}
            />
          }
        />
      </SharedTooltipProvider>,
    );
    const composer = screen.getByRole("textbox", { name: "Composer" });
    await userEvent.click(composer);
    await userEvent.hover(screen.getByRole("button", { name: "Preview" }));
    await expect.element(page.getByText("Done", { exact: true })).toBeInTheDocument();
    const node = document.querySelector<HTMLElement>("[data-sidebar-reply]")!;
    expect(node.clientHeight).toBeGreaterThan(0);
    expect(visit).not.toHaveBeenCalled();
    const reply = page.getByRole("textbox", { name: "Quick reply" });
    if (scenario === "running") {
      const activity = page.getByText("Running command", { exact: true }).element();
      expect(activity.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        node.getBoundingClientRect().bottom,
      );
      expect(activity.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        reply.element().getBoundingClientRect().top,
      );
      return;
    }
    if (scenario === "reply") {
      using start = vi
        .spyOn(threadEnvironment.startTurn, "run")
        .mockReturnValueOnce(Effect.interrupt)
        .mockReturnValue(Effect.succeed({ sequence: 2 }));
      expect(document.activeElement).toBe(composer.element());
      expect(node.closest('[data-slot="tooltip-popup"]')?.querySelector("details")).toBeNull();
      await userEvent.fill(reply, "接着做");
      await userEvent.hover(composer);
      await userEvent.keyboard("{Shift>}{Enter}{/Shift}第二行");
      await act(() => {
        reply
          .element()
          .dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
          );
      });
      expect(start).not.toHaveBeenCalled();
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("alert")).toBeVisible();
      await expect.element(reply).toHaveValue("接着做\n第二行");
      await userEvent.keyboard("{Escape}");
      await expect.element(reply).not.toBeInTheDocument();
      await userEvent.hover(screen.getByRole("button", { name: "Preview" }));
      await expect.element(reply).toHaveValue("接着做\n第二行");
      await userEvent.click(page.getByRole("button", { name: "Send message" }));
      await expect.element(reply).toHaveValue("");
      expect(start).toHaveBeenCalledTimes(2);
      expect(start).toHaveBeenLastCalledWith(expect.anything(), {
        environmentId: thread.environmentId,
        input: expect.objectContaining({
          threadId,
          modelSelection: thread.modelSelection,
          message: expect.objectContaining({ text: "接着做\n第二行", role: "user" }),
        }),
      });
      expect(visit).not.toHaveBeenCalled();
      expect(onOpen).not.toHaveBeenCalled();
      await expect.element(composer).toHaveValue("Original draft");
      return;
    }
    await expect.element(reply).not.toBeInTheDocument();
    if (scenario === "open") {
      await userEvent.click(page.getByRole("button", { name: "Open thread" }));
      expect(onOpen).toHaveBeenCalledTimes(1);
      return;
    }
    using _clock = fakeTimers();
    await act(() => {
      node.dispatchEvent(new Event("load"));
    });
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    if (scenario === "long") {
      expect(node.scrollHeight).toBeGreaterThan(node.clientHeight);
      await act(() => {
        node.scrollTop = node.scrollHeight;
        node.dispatchEvent(new Event("scroll"));
      });
    }
    expect(visit).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(composer.element());
    expect(page.getByRole("button", { name: "Mark as read" }).query()).toBeNull();
  },
);
