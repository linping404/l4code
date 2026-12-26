import appCss from "../index.css?inline";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import * as ThreadUndo from "@t3tools/client-runtime/state/thread-undo";
import { sortSettledThreads } from "@t3tools/client-runtime/state/thread-sort";
import * as shelfHooks from "../state/olderSettledShelf";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { IssueTrackerKind } from "@t3tools/contracts/issue";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { resolveSidebarRowLayout } from "./sidebar/sidebarRowLayout";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { THREAD_STARRED_TAG } from "@t3tools/contracts/threadTags";
import * as Cause from "effect/Cause";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { useState } from "react";

import { act, fakeTimers, render, stubGlobal } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { makeThreadFixture } from "../test-fixtures";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useNowMinute } from "../hooks/useNowMinute";
import { useProjectPin } from "../hooks/useProjectGroupUpdate";
import {
  __setClientSettingsForTests,
  getClientSettings,
  persistClientSettingsPatch,
} from "../hooks/useSettings";
import { ensureLocalApi } from "../localApi";
import { useArchivedThreadSnapshots } from "../lib/archivedThreadsState";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { I18nProvider } from "../i18n/I18nProvider";
import {
  readEnvironmentServerConfigLoaded,
  readThreadShell,
  useProjects,
  useQuietThreadShells,
  useServerConfigEnvironmentIds,
} from "../state/entities";
import { projectFaviconUrlAtom } from "../state/assets";
import { useEnvironmentIdentities } from "../state/environments";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { useThreadRunningTerminalIds } from "../state/terminalSessions";
import { useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { useUiStateStore } from "../uiStateStore";
import type { Project } from "../types";
import Sidebar from "./Sidebar";
import { THREAD_JUMP_HINT_SHOW_DELAY_MS } from "./Sidebar.logic";
import { SortableThreadRow } from "./sidebar/SidebarThreadRow";
import { SidebarPinnedList } from "./sidebar/SidebarPinnedList";
import { SharedTooltipProvider } from "./ui/shared-tooltip";
import { SidebarProvider } from "./ui/sidebar";

vi.mock(import("../state/olderSettledShelf"), async (original) => {
  const actual = await original();
  return { ...actual, useOlderSettledShelf: vi.fn(actual.useOlderSettledShelf) };
});
vi.mock("../state/assets", { spy: true });
vi.mock("@t3tools/client-runtime/state/thread-sort", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useNowMinute", { spy: true });
vi.mock("../hooks/useProjectGroupUpdate", { spy: true });
vi.mock("../hooks/useThreadRouteTarget", { spy: true });
vi.mock("./sidebar/SidebarThreadRow", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../state/use-orchestration-command", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("../lib/archivedThreadsState", { spy: true });
vi.mock("../state/terminalSessions", { spy: true });
vi.mock(import("../state/server"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  // The desktop defaults: holding Mod alone already matches a thread jump.
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+1", command: "thread.jump.1" },
    { key: "mod+2", command: "thread.jump.2" },
    { key: "mod+7", command: "thread.jump.7" },
    { key: "mod+shift+[", command: "thread.previous" },
    { key: "ctrl+tab", command: "thread.next" },
    { key: "ctrl+shift+tab", command: "thread.previous" },
  ]);
  return { ...(await original()), primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
vi.mock("../commandPaletteBus", () => ({
  openCommandPalette: vi.fn(),
  isCommandPaletteOpen: () => false,
}));
vi.mock("./sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

describe("sidebar header new thread", () => {
  it.each([
    { mode: "normal", count: 2, shift: false, picker: true },
    { mode: "boring", count: 1, shift: false, picker: false },
  ] as const)("$mode sidebar, $count projects, shift=$shift: picker=$picker", async (scenario) => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: scenario.mode === "boring",
    });
    const projects = [project("active"), project("idle")].slice(0, scenario.count);
    const currentProjectRef = {
      environmentId: projects[0]!.environmentId,
      projectId: projects[0]!.id,
    };
    const startThread = vi.fn().mockResolvedValue(null);
    vi.mocked(useProjects).mockReturnValue(projects);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: currentProjectRef,
      defaultProjectFallbackReady: true,
      handleNewThread: startThread,
      routeDraftId: null,
      routeThreadRef: null,
    });
    vi.mocked(openCommandPalette).mockClear();
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "New thread", exact: true }), {
      modifiers: scenario.shift ? ["Shift"] : [],
    });

    if (scenario.picker) {
      expect(openCommandPalette).toHaveBeenCalledExactlyOnceWith({ open: "new-thread-in" });
      expect(startThread).not.toHaveBeenCalled();
    } else {
      expect(openCommandPalette).not.toHaveBeenCalled();
      expect(startThread).toHaveBeenCalledExactlyOnceWith(currentProjectRef);
    }
  });
});

it("hides and restores an environment's threads and drafts from the project picker", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const ui = useUiStateStore.getState();
  const drafts = useComposerDraftStore.getState();
  stack.defer(() => useUiStateStore.setState(ui, true));
  stack.defer(() => useComposerDraftStore.setState(drafts, true));
  useUiStateStore.setState({ sidebarProjectScopeKeys: [], sidebarExcludedEnvironmentIds: [] });
  const local = project("web");
  const remote = { ...project("api"), environmentId: EnvironmentId.make("remote") };
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local.environmentId, label: "Laptop" },
    { environmentId: remote.environmentId, label: "Studio" },
  ]);
  vi.mocked(useProjects).mockReturnValue([local, remote]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    threadShell(local.id, 0),
    { ...threadShell(remote.id, 1), environmentId: remote.environmentId },
  ]);
  stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
  stack.defer(() => vi.mocked(useProjects).mockRestore());
  stack.defer(() => vi.mocked(useQuietThreadShells).mockRestore());
  const draftId = DraftId.make("studio-draft");
  drafts.setProjectDraftThreadId(scopeProjectRef(remote.environmentId, remote.id), draftId, {
    threadId: ThreadId.make("studio-thread"),
  });
  drafts.setPrompt(draftId, "Unsent on Studio");

  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
  );
  const draft = screen.getByTestId("sidebar-draft-row");
  const remoteThread = screen.getByText("Thread 1").first();
  await expect.element(draft).toBeInTheDocument();
  await expect.element(remoteThread).toBeInTheDocument();
  await screen.getByRole("combobox", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "All environments" }).click();
  await page.getByRole("checkbox", { name: "Studio" }).click();
  await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
  await expect.element(remoteThread).not.toBeInTheDocument();
  await expect.element(draft).not.toBeInTheDocument();
  await page.getByRole("checkbox", { name: "All environments" }).click();
  await expect.element(remoteThread).toBeInTheDocument();
  await expect.element(draft).toBeInTheDocument();
});

it("offers a way back when the environment filter hides every thread", async () => {
  using stack = new DisposableStack();
  const ui = useUiStateStore.getState();
  stack.defer(() => useUiStateStore.setState(ui, true));
  const local = project("web");
  const remote = { ...project("api"), environmentId: EnvironmentId.make("remote") };
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [],
    sidebarExcludedEnvironmentIds: [local.environmentId],
  });
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local.environmentId, label: "Laptop" },
    { environmentId: remote.environmentId, label: "Studio" },
  ]);
  vi.mocked(useProjects).mockReturnValue([local, remote]);
  vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(local.id, 0)]);
  stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
  stack.defer(() => vi.mocked(useProjects).mockRestore());
  stack.defer(() => vi.mocked(useQuietThreadShells).mockRestore());

  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
  );
  await expect
    .element(screen.getByText("No threads in the selected environments"))
    .toBeInTheDocument();
  await screen.getByRole("button", { name: "Show all environments" }).click();
  await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
  expect(useUiStateStore.getState().sidebarExcludedEnvironmentIds).toEqual([]);
});

// regression: #33251 opening a thread outside the project filter reset it to All projects
it("keeps unrelated projects filtered out when a thread outside the filter opens", async () => {
  using stack = new DisposableStack();
  const ui = useUiStateStore.getState();
  stack.defer(() => useUiStateStore.setState(ui, true));
  const [filtered, opened, unrelated] = [project("web"), project("api"), project("docs")];
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [`local:${filtered.workspaceRoot}`],
    sidebarExcludedEnvironmentIds: [],
  });
  const openedThread = threadShell(opened.id, 1);
  vi.mocked(useProjects).mockReturnValue([filtered, opened, unrelated]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    threadShell(filtered.id, 0),
    openedThread,
    threadShell(unrelated.id, 2),
  ]);
  vi.mocked(useThreadRouteTarget).mockReturnValue(null);
  stack.defer(() => vi.mocked(useProjects).mockRestore());
  stack.defer(() => vi.mocked(useQuietThreadShells).mockRestore());
  stack.defer(() => vi.mocked(useThreadRouteTarget).mockRestore());
  const routeReveal = { observedKey: null, pendingKey: null };
  const sidebar = () => (
    <SidebarProvider>
      <Sidebar routeReveal={routeReveal} />
    </SidebarProvider>
  );

  await using screen = await render(sidebar());
  await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();
  await expect.element(screen.getByText("Thread 1")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Thread 2")).not.toBeInTheDocument();

  vi.mocked(useThreadRouteTarget).mockReturnValue({
    kind: "server",
    threadRef: scopeThreadRef(openedThread.environmentId, openedThread.id),
  });
  await screen.rerender(sidebar());
  await expect.element(screen.getByText("Thread 1").first()).toBeInTheDocument();
  expect(useUiStateStore.getState().sidebarProjectScopeKeys).not.toEqual([]);
  await expect.element(screen.getByText("Thread 2")).not.toBeInTheDocument();
});

// regression: #38623 unsent drafts are listed above threads but mod+1..9 skipped them
describe("sidebar numbered jumps", () => {
  it("numbers the unsent draft at the top before the threads below it", async () => {
    const initial = useComposerDraftStore.getState();
    using stack = new DisposableStack();
    stack.defer(() => useComposerDraftStore.setState(initial, true));
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const web = project("web");
    vi.mocked(useProjects).mockReturnValue([web]);
    const thread = { ...threadShell(web.id, 0), pinnedAt: "2026-01-01T00:00:00.000Z" };
    vi.mocked(useQuietThreadShells).mockReturnValue([thread]);
    const threadRef = scopeThreadRef(thread.environmentId, thread.id);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: null,
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn(),
      routeDraftId: null,
      routeThreadRef: threadRef,
    });
    const draftId = DraftId.make("unsent-draft");
    initial.setProjectDraftThreadId(scopeProjectRef(web.environmentId, web.id), draftId, {
      threadId: ThreadId.make("unsent-draft-thread"),
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    initial.setPrompt(draftId, "Unsent prompt");

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const draftRow = screen.getByTestId("sidebar-draft-row");
    await expect.element(draftRow).toBeInTheDocument();
    await expect
      .element(screen.getByTestId("sidebar-row-card").getByText("Thread 0"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByTestId("sidebar-row-folder").getByText("Thread 0"))
      .toBeInTheDocument();
    const pinnedHeader = screen.getByTestId("sidebar-pinned-shelf-toggle");
    await pinnedHeader.click();
    await expect.element(screen.getByTestId("sidebar-row-card")).not.toBeInTheDocument();
    await expect.element(screen.getByTestId("sidebar-row-folder")).toBeInTheDocument();
    await pinnedHeader.click();
    await expect.element(screen.getByTestId("sidebar-row-card")).toBeInTheDocument();
    await userEvent.keyboard("{Control>}");
    await expect.element(screen.getByText("Ctrl+1")).toBeVisible();
    await expect.element(draftRow.getByText("Ctrl+1")).toBeVisible();
    for (const row of ["sidebar-row-card", "sidebar-row-folder"]) {
      await expect.element(screen.getByTestId(row).getByText("Ctrl+2")).toBeVisible();
    }
    await userEvent.keyboard("{/Control}");

    // Previous thread from the open thread steps up to the draft above it.
    await userEvent.keyboard("{Control>}{Shift>}{BracketLeft}{/Shift}{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(`/draft/${draftId}`),
    );
    await userEvent.keyboard("{Control>}2{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).not.toBe(`/draft/${draftId}`),
    );
    await userEvent.keyboard("{Control>}1{/Control}");
    await vi.waitFor(() =>
      expect(screen.router!.state.location.pathname).toBe(`/draft/${draftId}`),
    );
  });

  it("限高项目只给露出的会话编号，滚动和折叠后提示与数字跳转一致", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const previous = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previous));
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: true,
      sidebarProjectSortOrder: "manual",
    });
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
    const first = project("jump-first");
    const last = project("jump-last");
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useProjects).mockReturnValue([first, last]);
    stack.defer(() => {
      vi.mocked(useThreadRouteTarget).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
    });
    vi.mocked(useQuietThreadShells).mockReturnValue([
      ...Array.from({ length: 8 }, (_, i) => threadShell(first.id, i)),
      threadShell(last.id, 8),
    ]);
    await using screen = await render(
      <SidebarProvider>
        <div className="flex h-150 w-64 flex-col">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    const rows = screen.getByTestId("sidebar-row-folder");
    const scroller = rows
      .first()
      .element()
      .closest<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
    await userEvent.keyboard("{Control>}");
    await expect.element(rows.nth(0).getByText("Ctrl+1")).toBeVisible();
    await expect.element(rows.nth(8).getByText("Ctrl+7")).toBeVisible();
    scroller.scrollTop = scroller.scrollHeight;
    await expect.element(rows.nth(2).getByText("Ctrl+1")).toBeVisible();
    await userEvent.keyboard("{/Control}");
    await userEvent.keyboard("{Control>}7{/Control}");
    await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/local/thread-8"));
    await screen.getByText("jump-first").click();
    await vi.waitFor(() => expect(rows.elements()).toHaveLength(1));
    await userEvent.keyboard("{Control>}");
    await expect.element(rows.last().getByText("Ctrl+1")).toBeVisible();
    await userEvent.keyboard("{/Control}");
  });
});

function threadShell(projectId: ProjectId, index: number): EnvironmentThreadShell {
  return makeThreadFixture({
    environmentId: EnvironmentId.make("local"),
    id: ThreadId.make(`thread-${index}`),
    projectId,
    title: `Thread ${index}`,
  });
}

it("默认拖动项目标题连同会话一起排序，无项目固定在末尾，自动排序禁用拖拽", async () => {
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const previous = getClientSettings();
  const previousOrder = useUiStateStore.getState().projectOrder;
  stack.defer(() => {
    __setClientSettingsForTests(previous);
    useUiStateStore.setState({ projectOrder: previousOrder });
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
  });
  const settings = { ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true };
  __setClientSettingsForTests(settings);
  const first = project("drag-a");
  const last = project("drag-b");
  vi.mocked(useProjects).mockReturnValue([{ ...project("scratch"), isScratch: true }, first, last]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    threadShell(first.id, 0),
    threadShell(last.id, 1),
  ]);
  await using screen = await render(
    <SidebarProvider>
      <div className="flex h-150 w-64 flex-col">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </div>
    </SidebarProvider>,
  );
  const headings = screen.getByTestId("sidebar-project-folder");
  const a = screen.getByText("drag-a");
  const b = screen.getByText("drag-b");
  await expect.element(headings.first().getByText("drag-a")).toBeVisible();
  expect(headings.last().element().querySelector("button")!.draggable).toBe(false);
  const insertion = screen.getByTestId("sidebar-project-insertion");
  const preview = async (source: Element, target: Element) => {
    const dataTransfer = new DataTransfer();
    const drag = (element: Element, type: string) =>
      act(() => {
        element.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
        );
      });
    await drag(source, "dragstart");
    const { left, top } = source.getBoundingClientRect();
    expect(document.elementFromPoint(left + 2, top + 2)?.closest("button")).toBe(
      source.closest("button"),
    );
    await drag(target, "dragenter");
    expect(target.closest("[data-thread-move-over]")).toBeNull();
    const { previousElementSibling, nextElementSibling } = insertion.element();
    const line = insertion.element().firstElementChild!.getBoundingClientRect();
    const gap = document.elementFromPoint(line.left + 8, line.top + 1)!;
    const over = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer });
    await act(() => {
      gap.dispatchEvent(over);
    });
    expect(over.defaultPrevented).toBe(true);
    await drag(source, "dragend");
    expect(insertion.query()).toBeNull();
    return { previousElementSibling, nextElementSibling };
  };
  const aThread = screen.getByText("Thread 0");
  const bThread = screen.getByText("Thread 1");
  const after = await preview(a.element(), bThread.element());
  expect(after.previousElementSibling?.textContent).toContain("Thread 1");
  const before = await preview(b.element(), aThread.element());
  expect(before.nextElementSibling).toBe(headings.first().element());
  await userEvent.dragAndDrop(a, bThread);
  await expect.element(headings.first().getByText("drag-b")).toBeVisible();
  await expect.element(headings.nth(1).getByText("drag-a")).toBeVisible();
  expect(headings.nth(1).element().nextElementSibling?.textContent).toContain("Thread 0");
  await userEvent.dragAndDrop(a, b);
  await expect.element(headings.first().getByText("drag-a")).toBeVisible();
  await act(() =>
    persistClientSettingsPatch({ sidebarProjectSortOrder: "updated_at" }, async () => {}),
  );
  expect(a.element().closest("button")!.draggable).toBe(false);
});

it("向下拖动置顶项目跨过普通项目，取消置顶成功后才按显示顺序保存", async () => {
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const previous = getClientSettings();
  const previousOrder = useUiStateStore.getState().projectOrder;
  stack.defer(() => {
    __setClientSettingsForTests(previous);
    useUiStateStore.setState({ projectOrder: previousOrder });
    vi.mocked(useProjectPin).mockRestore();
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
  });
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
  const pinned = { ...project("pinned-from"), pinnedAt: "2026-01-01T00:00:00.000Z" };
  const target = project("open-to");
  const setPinned = vi
    .fn()
    .mockResolvedValueOnce(AsyncResult.failure(Cause.interrupt()))
    .mockResolvedValue(AsyncResult.success(undefined));
  vi.mocked(useProjectPin).mockReturnValue({
    canPinProjectGroup: () => true,
    setProjectGroupPinned: setPinned,
    toggleProjectGroupPin: vi.fn(),
  });
  vi.mocked(useProjects).mockReturnValue([target, project("other"), pinned]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    ...Array.from({ length: 4 }, (_, i) => threadShell(pinned.id, i)),
    threadShell(target.id, 4),
  ]);
  await using screen = await render(
    <SidebarProvider>
      <div className="flex h-150 w-64 flex-col">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </div>
    </SidebarProvider>,
  );
  const source = screen.getByText("pinned-from");
  const destination = screen.getByText("Thread 4");
  const folders = screen.getByTestId("sidebar-project-folder");
  await expect.element(folders.first().getByText("pinned-from")).toBeVisible();
  await expect.element(folders.first().getByRole("img", { name: "Pinned" })).toBeVisible();
  await expect.element(folders.nth(1).getByRole("img", { name: "Pinned" })).not.toBeInTheDocument();
  await expect.element(folders.last().getByText("other")).toBeVisible();
  await userEvent.dragAndDrop(source, destination);
  expect(setPinned).toHaveBeenCalledWith(expect.objectContaining({ pinned: true }), false);
  expect(useUiStateStore.getState().projectOrder).toEqual(previousOrder);
  await userEvent.dragAndDrop(source, destination);
  expect(setPinned).toHaveBeenCalledTimes(2);
  expect(useUiStateStore.getState().projectOrder.slice(-3)).toEqual([
    expect.stringContaining("open-to"),
    expect.stringContaining("pinned-from"),
    expect.stringContaining("other"),
  ]);
});

it("项目便签悬停查看，移入正文即可输入，移出归还焦点，组词结束后才切换项目", async () => {
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
  const projects = [project("notes-web"), project("notes-api")];
  vi.mocked(useProjects).mockReturnValue(projects);
  vi.mocked(useQuietThreadShells).mockReturnValue(projects.map((p, i) => threadShell(p.id, i)));
  stack.defer(() => {
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
    for (const p of projects)
      localStorage.removeItem(`t3code:sidebar:project-note:local:${p.workspaceRoot}`);
  });
  const sidebar = (
    <SidebarProvider>
      <div className="flex w-64 flex-col">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </div>
      <textarea
        className="fixed right-0 bottom-0"
        aria-label="Current draft"
        defaultValue="保留草稿"
      />
    </SidebarProvider>
  );
  await using screen = await render(sidebar);
  const web = screen.getByRole("button", { name: "Note for notes-web" });
  const api = screen.getByRole("button", { name: "Note for notes-api" });
  const draft = screen.getByRole("textbox", { name: "Current draft" });
  const note = page.getByRole("textbox", { name: "Note for notes-web" });
  const other = page.getByRole("textbox", { name: "Note for notes-api" });
  const longNote = "项目细节\n".repeat(80) + "最后一行";
  await draft.click();
  await web.hover();
  await expect.element(note).toHaveValue("");
  await expect.element(draft).toHaveFocus();
  await web.click();
  await expect.element(draft).toHaveFocus();
  await note.hover();
  await expect.element(note).toHaveFocus();
  await userEvent.keyboard("web");
  await expect.element(note).toHaveValue("web");
  await api.hover();
  await expect.element(other).toHaveValue("");
  await expect.element(note).not.toBeInTheDocument();
  await expect.element(draft).toHaveFocus();
  await other.hover();
  await userEvent.keyboard("api");
  await expect.element(other).toHaveValue("api");
  const field = other.element();
  await act(() => {
    field.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  {
    using _timers = fakeTimers();
    await web.hover();
    await act(() => vi.advanceTimersByTime(500));
    expect(document.activeElement).toBe(field);
    expect(note.query()).toBeNull();
  }
  await act(() => {
    field.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "接口" }));
    document.execCommand("insertText", false, "接口");
  });
  await expect.element(note).toHaveValue("web");
  await note.hover();
  await userEvent.keyboard("2");
  await expect.element(note).toHaveValue("web2");
  await note.fill(longNote);
  await draft.hover();
  await expect.element(note).not.toBeInTheDocument();
  await expect.element(draft).toHaveFocus();
  await screen.rerender(null);
  await screen.rerender(sidebar);
  await api.hover();
  await expect.element(other).toHaveValue("api接口");
  await other.hover();
  await other.fill("");
  await draft.click();
  await expect.element(other).not.toBeInTheDocument();
  expect(document.activeElement).toBe(draft.element());
  await web.hover();
  await expect.element(note).toHaveValue(longNote);
  await expect.element(draft).toHaveFocus();
  await note.hover();
  await expect.element(note).toHaveFocus();
  const editor = note.element() as HTMLTextAreaElement;
  expect(editor.scrollTop).toBe(0);
  editor.scrollTop = editor.scrollHeight;
  expect(editor.scrollTop).toBeGreaterThan(0);
  await note.click();
  expect(editor.scrollTop).toBeGreaterThan(0);
  await draft.hover();
  await expect.element(note).not.toBeInTheDocument();
  await expect.element(draft).toHaveFocus();
  await expect.element(draft).toHaveValue("保留草稿");
  await api.hover();
  await expect.element(other).toHaveValue("");
  draft.element().setAttribute("data-prompt-composing", "");
  await other.hover();
  expect(document.activeElement).toBe(draft.element());
  draft.element().removeAttribute("data-prompt-composing");
  await act(() => {
    draft.element().dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
  });
  await expect.element(other).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(other).not.toBeInTheDocument();
  await expect.element(draft).toHaveFocus();
  await act(() => web.element().focus());
  await userEvent.keyboard("{Enter}");
  await expect.element(note).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(note).not.toBeInTheDocument();
  await expect.element(web).toHaveFocus();
});

it.each([true, false])(
  "侧栏按前四条实际高度滚动，调高后减少会话不留空白，最近区 %s",
  async (recent) => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const shelf = recent ? "recent" : "pinned";
    const key = `t3code:sidebar:${shelf}-max-height`;
    const previous = localStorage.getItem(key);
    localStorage.removeItem(key);
    stack.defer(() =>
      previous === null ? localStorage.removeItem(key) : localStorage.setItem(key, previous),
    );
    const view = (count: number) => (
      <ul>
        <SidebarPinnedList label={shelf} sorting={false} recent={recent}>
          {Object.entries({ A: 48, B: 64, C: 48, D: 52, E: 48, F: 48 })
            .slice(0, count)
            .map(([name, height]) => (
              <li key={name} style={{ height }}>
                Thread {name}
              </li>
            ))}
        </SidebarPinnedList>
      </ul>
    );
    await using screen = await render(view(1));
    const viewport = () => screen.getByTestId(`sidebar-${shelf}-list`).element();
    const handle = screen.getByRole("separator", { name: shelf });
    expect(handle.query()).toBeNull();
    expect(viewport().clientHeight).toBe(48);
    await screen.rerender(view(4));
    expect(handle.query()).toBeNull();
    expect(viewport().clientHeight).toBe(215);
    await screen.rerender(view(5));
    await expect.element(handle).toBeVisible();
    expect(viewport().clientHeight).toBe(215);
    await act(() => (handle.element() as HTMLElement).focus());
    await userEvent.keyboard("{ArrowUp}");
    expect(viewport().clientHeight).toBe(199);
    await screen.rerender(view(4));
    expect(handle.query()).toBeNull();
    expect(viewport().clientHeight).toBe(215);
    await screen.rerender(view(6));
    expect(viewport().clientHeight).toBe(199);
    await handle.dblClick();
    expect(viewport().clientHeight).toBe(215);
    viewport().scrollTop = 49;
    expect(viewport().scrollTop).toBe(49);
    await act(() => (handle.element() as HTMLElement).focus());
    for (let i = 0; i < 4; i++) await userEvent.keyboard("{ArrowDown}");
    await vi.waitFor(() => expect(viewport().clientHeight).toBeGreaterThanOrEqual(264));
    await screen.rerender(view(1));
    expect(viewport().clientHeight).toBe(48);
    await screen.rerender(view(6));
    expect(viewport().clientHeight).toBeGreaterThanOrEqual(264);
    await handle.dblClick();
    await vi.waitFor(() => expect(viewport().clientHeight).toBe(215));
    (viewport().firstElementChild as HTMLElement).style.height = "73px";
    await vi.waitFor(() => expect(viewport().clientHeight).toBe(240));
  },
);

it("Ctrl+Tab 只在最近会话中按发送顺序双向循环，折叠后仍可切换", async () => {
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const previous = getClientSettings();
  stack.defer(() => {
    __setClientSettingsForTests(previous);
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
  });
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
  const p = project("cycle");
  const now = Date.parse("2026-01-01T08:00:00.000Z");
  using _clock = fakeTimers({ now });
  const storageKey = "t3code:sidebar:recent-read";
  const saved = localStorage.getItem(storageKey);
  localStorage.removeItem(storageKey);
  stack.defer(() =>
    saved === null ? localStorage.removeItem(storageKey) : localStorage.setItem(storageKey, saved),
  );
  const sent = (index: number) => ({
    ...threadShell(p.id, index),
    latestUserAuthoredMessageAt: new Date(now - index * 60_000).toISOString(),
    hasPendingApprovals: true,
  });
  vi.mocked(useProjects).mockReturnValue([p]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    { ...sent(0), pinnedAt: new Date(now).toISOString() },
    sent(3),
    sent(1),
    sent(2),
  ]);
  const root = createRootRoute();
  const threadRoute = createRoute({
    getParentRoute: () => root,
    path: "/$environmentId/$threadId",
    component: () => (
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([threadRoute]),
    history: createMemoryHistory({ initialEntries: ["/local/thread-0"] }),
  });
  await router.load();
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const cycle = async (index: number, reverse = false) => {
    await userEvent.keyboard(
      reverse ? "{Control>}{Shift>}{Tab}{/Shift}{/Control}" : "{Control>}{Tab}{/Control}",
    );
    await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/local/thread-${index}`));
  };
  await cycle(1);
  await cycle(3, true);
  const toggle = screen.getByTestId("sidebar-recent-shelf-toggle");
  await toggle.click();
  await cycle(1);
  await cycle(2);
  await toggle.click();
  await screen.getByRole("button", { name: "Clear all" }).click();
  await cycle(2);
});

it("最近与置顶互斥，折叠保留提醒，移除和清空不改变置顶和项目", async () => {
  await using _viewport = await useDesktopViewport();
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const previous = getClientSettings();
  stack.defer(() => {
    __setClientSettingsForTests(previous);
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
  });
  for (const key of ["t3code:sidebar:recent-read", "t3code:sidebar:recent-expanded"]) {
    const value = localStorage.getItem(key);
    localStorage.removeItem(key);
    stack.defer(() =>
      value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value),
    );
  }
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: true });
  const p = project("recent");
  const sent = "2026-01-01T08:00:00.000Z";
  using _clock = fakeTimers({ now: Date.parse(sent) });
  const before = "2025-12-01T00:00:00.000Z";
  const read = { ...threadShell(p.id, 91), latestUserAuthoredMessageAt: sent, pinnedAt: sent };
  const waiting = {
    ...threadShell(p.id, 92),
    latestUserAuthoredMessageAt: before,
    hasPendingApprovals: true,
  };
  vi.mocked(useProjects).mockReturnValue([p]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    waiting,
    read,
    { ...threadShell(p.id, 94), latestUserAuthoredMessageAt: sent },
    { ...threadShell(p.id, 93), latestUserAuthoredMessageAt: before, lastVisitedAt: sent },
  ]);
  await using screen = await render(
    <SidebarProvider>
      <div className="flex h-200 w-72 flex-col">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </div>
    </SidebarProvider>,
  );
  const recent = screen.getByTestId("sidebar-recent-list");
  const pinned = screen.getByTestId("sidebar-pinned-list");
  const projects = screen.getByRole("heading", { name: "Projects", exact: true });
  await expect.element(projects).toBeVisible();
  const heading = projects.element().getBoundingClientRect();
  expect(heading.top).toBeGreaterThan(pinned.element().getBoundingClientRect().bottom);
  expect(heading.bottom).toBeLessThanOrEqual(
    screen.getByTestId("sidebar-project-folder").first().element().getBoundingClientRect().top,
  );
  expect(screen.getByRole("separator").elements()).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Clear all" }).element().textContent).toBe("Clear");
  expect(screen.getByRole("button", { name: "Unpin all" }).element().textContent).toBe("Clear");
  const folder = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread 91" });
  await expect.element(recent.getByText("Thread 91")).not.toBeInTheDocument();
  await expect.element(recent.getByText("Thread 94")).toBeVisible();
  const attention = screen.getByTestId("sidebar-recent-attention");
  expect(attention.element().textContent).toBe("1");
  await expect.element(recent.getByText("Thread 93")).not.toBeInTheDocument();
  const toggle = screen.getByTestId("sidebar-recent-shelf-toggle");
  await toggle.click();
  await expect.element(recent).not.toBeInTheDocument();
  expect(attention.element().textContent).toBe("1");
  using navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);
  await attention.click();
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({ params: expect.objectContaining({ threadId: waiting.id }) }),
  );
  await expect.element(recent).not.toBeInTheDocument();
  await expect.element(pinned).toBeVisible();
  await toggle.click();
  await recent.getByText("Thread 94").hover();
  await recent.getByRole("button", { name: "Remove from Recent" }).first().click();
  expect(navigate).toHaveBeenCalledTimes(1);
  await expect.element(recent.getByText("Thread 94")).not.toBeInTheDocument();
  await expect.element(recent.getByText("Thread 92")).toBeVisible();
  await screen.getByRole("button", { name: "Clear all" }).click();
  await expect.element(recent).not.toBeInTheDocument();
  await expect.element(pinned.getByText("Thread 91")).toBeVisible();
  await expect.element(folder).toBeVisible();
});

describe("置顶区按发送时间跨项目排列", () => {
  it.each([true, false])("切换已读状态不改变顺序和数字跳转，项目模式 %s", async (folders) => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const settings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(settings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, boringSidebarEnabled: folders });
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    const web = project("web");
    const api = project("api");
    const scratch: Project = { ...project("scratch"), isScratch: true };
    const createdAt = "2026-01-01T00:00:00.000Z";
    const pins = [web, api, web, api].map((owner, index) => ({
      ...threadShell(owner.id, index),
      createdAt,
      latestUserAuthoredMessageAt: `2026-01-01T00:0${index + 2}:00.000Z`,
      pinnedAt: "2026-01-01T00:00:00.000Z",
      pinOrderKey: ["g", "k", "p", "t"][index]!,
      remoteWorking: index === 2,
    }));
    const { lastVisitedAt: _visit, ...result } = threadShell(web.id, 4);
    const key = scopedThreadKey(scopeThreadRef(web.environmentId, result.id));
    const before = "2026-01-01T00:01:00.000Z";
    const completedAt = "2026-01-01T00:02:00.000Z";
    const previousVisits = useUiStateStore.getState().threadLastVisitedAtById;
    stack.defer(() => useUiStateStore.setState({ threadLastVisitedAtById: previousVisits }));
    useUiStateStore.setState({ threadLastVisitedAtById: { ...previousVisits, [key]: before } });
    vi.mocked(useProjects).mockReturnValue([api, web, scratch]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      ...pins,
      { ...threadShell(scratch.id, 5), createdAt, pinnedAt: before, pinOrderKey: "z" },
      {
        ...result,
        createdAt,
        latestUserAuthoredMessageAt: before,
        pinnedAt: before,
        pinOrderKey: "v",
        latestRun: {
          runId: RunId.make("done"),
          status: "completed",
          requestedAt: before,
          startedAt: before,
          completedAt,
          assistantMessageId: null,
        },
      },
    ]);
    const threadRef = scopeThreadRef(web.environmentId, pins[0]!.id);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: null,
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn(),
      routeDraftId: null,
      routeThreadRef: threadRef,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const list = screen.getByTestId("sidebar-pinned-list");
    await expect.element(list).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Projects" }).elements()).toHaveLength(
      folders ? 1 : 0,
    );
    await expect.element(screen.getByTestId("sidebar-recent-header")).not.toBeInTheDocument();
    const unread = screen.getByTestId("sidebar-pinned-unread");
    expect(unread.element().textContent).toBe("1");
    const cards = list.getByTestId("sidebar-row-card");
    const order = () => cards.elements().map((row) => row.textContent?.match(/Thread (\d+)/)?.[1]);
    const expected = ["3", "2", "1", "0", "4", "5"];
    expect(order()).toEqual(expected);
    await userEvent.keyboard("{Control>}");
    await expect.element(cards.nth(0).getByText("Ctrl+1")).toBeVisible();
    await expect.element(cards.nth(1).getByText("Ctrl+2")).toBeVisible();
    if (folders) {
      const folder = screen.getByTestId("sidebar-row-folder").filter({ hasText: "Thread 3" });
      await expect.element(folder.getByText("Ctrl+1")).toBeVisible();
    }
    await userEvent.keyboard("{/Control}");
    await act(() => useUiStateStore.getState().markThreadVisited(key, completedAt));
    await expect.element(unread).not.toBeInTheDocument();
    expect(order()).toEqual(expected);
    await act(() => useUiStateStore.getState().markThreadUnread(key, completedAt));
    expect(order()).toEqual(expected);
  });
});

it.each([false, true])(
  "置顶卡和项目行的收藏按钮靠右对齐，悬停不移位也不与操作按钮重叠，不再显示行内图钉，多行模式 %s",
  async (multiline) => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const settings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(settings));
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      boringSidebarEnabled: true,
      boringSidebarMultilineRows: multiline,
    });
    const web = project("web");
    const thread = {
      ...threadShell(web.id, 0),
      pinnedAt: web.createdAt,
      tags: [THREAD_STARRED_TAG],
      title: "验证项目中较长的会话标题与右侧收藏星标",
    };
    vi.mocked(useEnvironmentScope).mockReturnValue(true);
    vi.mocked(useProjects).mockReturnValue([web]);
    vi.mocked(useQuietThreadShells).mockReturnValue([thread]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([web.environmentId]));
    stack.defer(() => {
      vi.mocked(useEnvironmentScope).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
    });
    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 flex-col">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    const rows = [screen.getByTestId("sidebar-row-card"), screen.getByTestId("sidebar-row-folder")];
    const rightInsets = [];
    for (const row of rows) {
      await userEvent.hover(screen.getByTestId("sidebar-pinned-shelf-toggle"));
      expect(row.element().querySelector('button[aria-label="Unpin thread"]')).toBeNull();
      expect(row.element().querySelector('button[aria-label="Pin thread"]')).toBeNull();
      const star = row.getByRole("button", { name: "Remove from starred" });
      expect(getComputedStyle(star.element()).opacity).toBe("1");
      const before = star.element().getBoundingClientRect();
      rightInsets.push(row.element().getBoundingClientRect().right - before.right);
      expect([before.width, before.height]).toEqual([24, 24]);
      await userEvent.hover(row);
      const after = star.element().getBoundingClientRect();
      expect([after.x, after.y]).toEqual([before.x, before.y]);
      const settle = row
        .getByRole("button", { name: "Settle thread" })
        .element()
        .getBoundingClientRect();
      expect(settle.right).toBeLessThanOrEqual(after.left);
      expect(star.element().contains(document.elementFromPoint(before.x + 12, before.y + 12))).toBe(
        true,
      );
    }
    expect(rightInsets[0]).toBe(rightInsets[1]);
  },
);

it("已收藏区位于已搞定上方，合并活跃、已搞定和已归档收藏，点击归档项直接只读打开并高亮，右键支持取消归档", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
  });
  window.localStorage.removeItem("t3code:sidebar:starred-expanded");
  const web = project("web");
  const activeStarred = {
    ...threadShell(web.id, 0),
    title: "Active starred",
    tags: [THREAD_STARRED_TAG],
  };
  const settledStarred = {
    ...threadShell(web.id, 1),
    title: "Settled starred",
    settledOverride: "settled" as const,
    settledAt: "2026-01-01T00:05:00.000Z",
    tags: [THREAD_STARRED_TAG],
  };
  const archivedStarredRaw = {
    ...threadShell(web.id, 2).source,
    title: "Archived starred",
    archivedAt: threadShell(web.id, 2).source.createdAt,
    tags: [THREAD_STARRED_TAG],
  };
  const command = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  using confirm = vi.spyOn(ensureLocalApi().dialogs, "confirm").mockResolvedValue(true);
  using contextMenu = vi.spyOn(ensureLocalApi().contextMenu, "show").mockResolvedValue("unarchive");
  vi.mocked(useThreadRouteTarget).mockReset();
  vi.mocked(useProjects).mockReturnValue([web]);
  vi.mocked(useQuietThreadShells).mockReturnValue([activeStarred, settledStarred]);
  vi.mocked(useArchivedThreadSnapshots).mockReturnValue({
    snapshots: [
      {
        environmentId: web.environmentId,
        snapshot: {
          schemaVersion: 1,
          snapshotSequence: 1,
          projects: [],
          threads: [archivedStarredRaw],
        },
      },
    ],
    error: null,
    isLoading: false,
    refresh: vi.fn(),
  });
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  vi.mocked(readEnvironmentScope).mockReturnValue(true);
  vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
  vi.mocked(useOrchestrationCommand).mockReturnValue(command);
  vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([web.environmentId]));
  stack.defer(() => {
    window.localStorage.removeItem("t3code:sidebar:starred-expanded");
    vi.mocked(useThreadRouteTarget).mockReset();
    vi.mocked(useProjects).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
    vi.mocked(useArchivedThreadSnapshots).mockReset();
    vi.mocked(useEnvironmentScope).mockReset();
    vi.mocked(readEnvironmentScope).mockReset();
    vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
    vi.mocked(useOrchestrationCommand).mockReset();
    vi.mocked(useServerConfigEnvironmentIds).mockReset();
  });

  const root = createRootRoute({
    component: () => (
      <SidebarProvider>
        <div className="flex w-64 flex-col">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
      createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
    disableGlobalCatchBoundary: true,
  });

  await using screen = await render(<RouterProvider router={router} />, { router: false });

  const starredHeader = screen.getByTestId("sidebar-starred-header").element();
  const settledHeader = screen.getByTestId("sidebar-settled-header").element();
  expect(
    starredHeader.compareDocumentPosition(settledHeader) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  const toggle = screen.getByTestId("sidebar-starred-shelf-toggle");
  await expect.element(toggle).toHaveTextContent("Starred3");
  await userEvent.click(toggle);

  const archivedRow = screen.getByTestId("sidebar-row-archived-starred");
  await expect.element(archivedRow).toBeVisible();
  expect(archivedRow.element().textContent).toContain("Archived starred");
  expect(archivedRow.element().textContent).toContain("Archived");

  // 未选中的已搞定收藏行整体置灰时，星标及其 SVG 仍应保持与其他收藏行一致的琥珀色。
  const starredSectionRows = Array.from(
    screen.container.querySelectorAll<HTMLElement>('[data-sidebar-section="starred"]'),
  );
  const activeStarredRow = starredSectionRows.find((el) =>
    el.textContent?.includes("Active starred"),
  );
  const settledStarredRow = starredSectionRows.find((el) =>
    el.textContent?.includes("Settled starred"),
  );
  expect(activeStarredRow).toBeDefined();
  expect(settledStarredRow).toBeDefined();
  const activeStarSvg = activeStarredRow!.querySelector('button[data-thread-star="true"] svg');
  const settledStarSvg = settledStarredRow!.querySelector('button[data-thread-star="true"] svg');
  const settledTitle = Array.from(settledStarredRow!.querySelectorAll<HTMLElement>("span")).find(
    (el) => el.textContent === "Settled starred",
  );
  expect(activeStarSvg).not.toBeNull();
  expect(settledStarSvg).not.toBeNull();
  expect(settledTitle).toBeDefined();
  const settledStarColor = getComputedStyle(settledStarSvg!).color;
  expect(settledStarColor).toBe(getComputedStyle(activeStarSvg!).color);
  expect(settledStarColor).not.toBe(getComputedStyle(settledTitle!).color);

  // 点击已归档收藏项直接只读打开，不弹窗、不取消归档，并高亮选中项。
  await userEvent.click(archivedRow);
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${web.environmentId}/${archivedStarredRaw.id}`);
  });
  expect(confirm).not.toHaveBeenCalled();
  expect(command).not.toHaveBeenCalled();
  await expect.element(archivedRow).toHaveAttribute("aria-current", "page");
  await expect.element(archivedRow).toHaveAttribute("data-active", "true");

  // 右键菜单仍提供取消归档、取消收藏与删除。
  archivedRow
    .element()
    .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  await vi.waitFor(() => {
    expect(contextMenu).toHaveBeenCalledTimes(1);
    expect(command).toHaveBeenCalledWith({
      environmentId: web.environmentId,
      input: { threadId: archivedStarredRaw.id },
    });
  });
  const menuItems = contextMenu.mock.calls[0]?.[0] ?? [];
  expect(menuItems.map((item) => item.id)).toEqual(["unarchive", "unstar", "delete"]);
});

it("折叠后清空置顶只确认一次，取消无操作，确认后仅处理实际置顶的会话", async () => {
  using stack = new DisposableStack();
  const settings = getClientSettings();
  stack.defer(() => __setClientSettingsForTests(settings));
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    boringSidebarEnabled: true,
    confirmThreadUnpin: true,
  });
  const web = project("web");
  const api = project("api");
  const pinnedAt = "2026-01-01T00:00:00.000Z";
  const threads = [
    { ...threadShell(web.id, 0), pinnedAt, remoteWorking: true },
    { ...threadShell(api.id, 1), pinnedAt },
    threadShell(web.id, 2),
  ];
  const command = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
  using confirm = vi
    .spyOn(ensureLocalApi().dialogs, "confirm")
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true);
  vi.mocked(useProjects).mockReturnValue([web, api]);
  vi.mocked(useQuietThreadShells).mockReturnValue(threads);
  vi.mocked(readEnvironmentScope).mockReturnValue(true);
  vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
  vi.mocked(useOrchestrationCommand).mockReturnValue(command);
  vi.mocked(readThreadShell).mockImplementation(
    (ref) => threads.find((thread) => thread.id === ref.threadId) ?? null,
  );
  stack.defer(() => {
    for (const thread of threads)
      ThreadUndo.invalidate(
        "pin",
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      );
    vi.mocked(readThreadShell).mockReset();
    vi.mocked(useOrchestrationCommand).mockReset();
    vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
    vi.mocked(readEnvironmentScope).mockReset();
    vi.mocked(useQuietThreadShells).mockReset();
    vi.mocked(useProjects).mockReset();
  });
  await using screen = await render(
    <SidebarProvider>
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
  );
  const toggle = screen.getByTestId("sidebar-pinned-shelf-toggle");
  if (toggle.element().getAttribute("aria-expanded") === "true") await toggle.click();
  const clear = screen.getByRole("button", { name: "Unpin all" });
  await clear.click();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(command).not.toHaveBeenCalled();
  await clear.click();
  await vi.waitFor(() => expect(command).toHaveBeenCalledTimes(2));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(command.mock.calls.map(([request]) => request.input.threadId).sort()).toEqual([
    "thread-0",
    "thread-1",
  ]);
  expect(toggle.element().getAttribute("aria-expanded")).toBe("false");
  await toggle.click();
});

describe("sidebar render isolation", () => {
  // regression: #33100 Cmd+J re-rendered every sidebar row, which took hundreds of ms with many threads
  it("does not re-render thread rows when a quick Mod shortcut opens and focuses the terminal", async () => {
    using stack = new DisposableStack();
    const activeProject = project("active");
    const threads = Array.from({ length: 5 }, (_, index) => threadShell(activeProject.id, index));
    const routeThreadRef: ScopedThreadRef = {
      environmentId: activeProject.environmentId,
      threadId: threads[0]!.id,
    };
    threads.unshift(threadShell(activeProject.id, 100));
    // A real wall-clock minute tick mid-test re-renders every row and reads as a leak.
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    const terminal = document.createElement("div");
    terminal.dataset.terminalOwner = "drawer";
    const terminalInput = document.createElement("textarea");
    terminal.append(terminalInput);
    document.body.append(terminal);
    stack.defer(() => terminal.remove());
    stack.defer(() => useTerminalUiStateStore.getState().setTerminalOpen(routeThreadRef, false));
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await expect.element(screen.getByText("Thread 4").first()).toBeInTheDocument();
    const rowRenders = () => vi.mocked(SortableThreadRow).mock.calls.length;

    using _timers = fakeTimers();
    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    const beforeShortcut = rowRenders();
    await userEvent.keyboard(`{${modifier}>}`);
    await act(() => useTerminalUiStateStore.getState().setTerminalOpen(routeThreadRef, true));
    await act(() => terminalInput.focus());
    await userEvent.keyboard(`{/${modifier}}`);
    await act(() => terminalInput.blur());
    expect(
      rowRenders() - beforeShortcut,
      "thread rows re-rendered while opening the terminal with a quick Mod shortcut",
    ).toBe(0);

    const jumpLabelsSince = (start: number) =>
      vi
        .mocked(SortableThreadRow)
        .mock.calls.slice(start)
        .map(([props]) => props.jumpLabel)
        .filter((label) => label !== null);
    const beforeHold = rowRenders();
    await userEvent.keyboard(`{${modifier}>}`);
    await act(() => vi.advanceTimersByTime(THREAD_JUMP_HINT_SHOW_DELAY_MS));
    expect(jumpLabelsSince(beforeHold), "holding Mod showed no jump hints").toHaveLength(2);
    expect(rowRenders() - beforeHold, "rows without a jump hint re-rendered").toBe(2);
    const beforeRelease = rowRenders();
    await userEvent.keyboard(`{/${modifier}}`);
    expect(rowRenders()).toBeGreaterThan(beforeRelease);
    expect(jumpLabelsSince(beforeRelease)).toEqual([]);
  });

  it("reuses the sorted Settled shelf while only an active thread changes", async () => {
    const activeProject = project("active");
    const active = threadShell(activeProject.id, 0);
    const settled = Array.from({ length: 40 }, (_, index) => ({
      ...threadShell(activeProject.id, index + 1),
      settledOverride: "settled" as const,
      settledAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }));
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([active, ...settled]);
    await using _restore = {
      [Symbol.asyncDispose]: async () => {
        vi.mocked(useNowMinute).mockReset();
        vi.mocked(useProjects).mockReset();
        vi.mocked(useQuietThreadShells).mockReset();
      },
    };
    const ui = () => (
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>
    );
    await using screen = await render(ui());
    await expect.element(screen.getByText("Thread 0").first()).toBeInTheDocument();

    const sortsBefore = vi.mocked(sortSettledThreads).mock.calls.length;
    const readsBefore = vi.mocked(useQuietThreadShells).mock.calls.length;
    for (let tick = 1; tick <= 5; tick += 1) {
      vi.mocked(useQuietThreadShells).mockReturnValue([
        { ...active, runningSubagentCount: tick },
        ...settled,
      ]);
      await screen.rerender(ui());
    }
    expect(vi.mocked(useQuietThreadShells).mock.calls.length - readsBefore).toBeGreaterThan(4);
    expect(
      vi.mocked(sortSettledThreads).mock.calls.length - sortsBefore,
      "redundant settled sorts while only an active thread changed",
    ).toBe(0);

    const resettled = { ...settled[0]!, settledAt: "2026-01-02T00:00:00.000Z" };
    vi.mocked(useQuietThreadShells).mockReturnValue([active, resettled, ...settled.slice(1)]);
    await screen.rerender(ui());
    const resorts = vi.mocked(sortSettledThreads).mock.results.slice(sortsBefore);
    expect(resorts).toHaveLength(1);
    expect(resorts[0]?.value[0]).toBe(resettled);
  });

  it("virtualizes a large projects menu, isolates thread rows, and defers offscreen and flyby favicons", async () => {
    using stack = new DisposableStack();
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());

    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarProjectSortOrder: "manual" });

    const previousScopeKeys = useUiStateStore.getState().sidebarProjectScopeKeys;
    useUiStateStore.getState().setSidebarProjectScopeKeys([]);
    stack.defer(() => useUiStateStore.getState().setSidebarProjectScopeKeys(previousScopeKeys));

    const projects = Array.from({ length: 120 }, (_, index) =>
      project(`project-${String(index).padStart(3, "0")}`),
    );
    const threads = Array.from({ length: 4 }, (_, index) => threadShell(projects[0]!.id, index));
    const routeThreadRef: ScopedThreadRef = {
      environmentId: projects[0]!.environmentId,
      threadId: threads[0]!.id,
    };

    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue(projects);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: projects[0]!.environmentId,
        projectId: projects[0]!.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    vi.mocked(projectFaviconUrlAtom).mockClear();
    stack.defer(() => {
      vi.mocked(useNowMinute).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useThreadRouteTarget).mockReset();
      vi.mocked(useHandleNewThread).mockReset();
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex h-[640px] w-72 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    await expect.element(screen.getByText("Thread 3").first()).toBeInTheDocument();

    const requestedMenuProjectCwds = () =>
      new Set(
        vi
          .mocked(projectFaviconUrlAtom)
          .mock.calls.map(([target]) => target.cwd)
          .filter((cwd) => cwd !== projects[0]!.workspaceRoot),
      );
    expect(requestedMenuProjectCwds().size).toBe(0);

    const rowRenders = () => vi.mocked(SortableThreadRow).mock.calls.length;
    const beforeOpen = rowRenders();
    await userEvent.click(screen.getByRole("combobox", { name: "Projects", exact: true }));
    const searchInput = page.getByPlaceholder("Search projects...");
    await expect.element(searchInput).toBeVisible();

    await vi.waitFor(() => {
      const items = document.querySelectorAll('[data-slot="combobox-item"]');
      expect(items.length).toBeGreaterThan(0);
      expect(items.length).toBeLessThan(35);
      expect(requestedMenuProjectCwds().size).toBeGreaterThan(0);
    });
    expect(rowRenders() - beforeOpen, "opening Projects menu re-rendered thread rows").toBe(0);

    const mountedOnOpen = document.querySelectorAll('[data-slot="combobox-item"]');
    expect(mountedOnOpen[0]?.getAttribute("aria-setsize")).toBe("122");
    expect(requestedMenuProjectCwds().size).toBeLessThan(mountedOnOpen.length);

    // Highlight an early option via keyboard before manually scrolling far away;
    // aria-activedescendant must keep resolving to that same mounted option.
    const searchInputEl = searchInput.element() as HTMLInputElement;
    await userEvent.keyboard("{ArrowDown}");
    let activeIdBeforeScroll = "";
    await vi.waitFor(() => {
      const activeId = searchInputEl.getAttribute("aria-activedescendant");
      expect(activeId).toBeTruthy();
      const activeOption = document.getElementById(activeId!);
      expect(activeOption?.textContent).toContain("project-000");
      activeIdBeforeScroll = activeId!;
    });

    // Jumping past middle rows settles on the destination without fetching skipped rows.
    const listRoot = document.querySelector<HTMLElement>('[data-slot="combobox-list"]')!;
    const scrollEl = Array.from(listRoot.querySelectorAll<HTMLElement>("*")).find(
      (element) => element.scrollHeight > element.clientHeight,
    )!;
    await act(() => {
      scrollEl.scrollTop = 960;
      scrollEl.dispatchEvent(new Event("scroll"));
      scrollEl.scrollTop = 2560;
      scrollEl.dispatchEvent(new Event("scroll"));
    });

    await vi.waitFor(() => {
      const hasDeepLoaded = Array.from(requestedMenuProjectCwds()).some((cwd) => {
        const match = /^\/projects\/project-(\d+)$/.exec(cwd);
        return match !== null && Number(match[1]) >= 65;
      });
      expect(hasDeepLoaded).toBe(true);
    });
    expect(requestedMenuProjectCwds().has("/projects/project-030")).toBe(false);
    expect(searchInputEl.getAttribute("aria-activedescendant")).toBe(activeIdBeforeScroll);
    const activeOptionAfterScroll = document.getElementById(activeIdBeforeScroll);
    expect(activeOptionAfterScroll).not.toBeNull();
    expect(activeOptionAfterScroll?.textContent).toContain("project-000");
    // Only the active row stays pinned offscreen; neighboring top rows still unmount.
    expect(
      Array.from(document.querySelectorAll('[data-slot="combobox-item"]')).some((item) =>
        item.textContent?.includes("project-002"),
      ),
    ).toBe(false);

    // Search stays isolated from thread rows, commits via Enter, and deep reopen skips row 0..5.
    const beforeSearch = rowRenders();
    await userEvent.type(searchInput, "project-095");
    await expect.element(page.getByText("project-095")).toBeVisible();
    expect(rowRenders() - beforeSearch, "searching projects re-rendered thread rows").toBe(0);
    await userEvent.keyboard("{Enter}");
    await expect.element(searchInput).not.toBeInTheDocument();
    expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([
      "local:/projects/project-095",
    ]);

    vi.mocked(projectFaviconUrlAtom).mockClear();
    await userEvent.click(screen.getByRole("combobox", { name: "Projects: project-095" }));
    const reopenedSearch = page.getByPlaceholder("Search projects...");
    await expect.element(page.getByText("project-095")).toBeVisible();
    await vi.waitFor(() => expect(requestedMenuProjectCwds().size).toBeGreaterThan(0));
    expect(requestedMenuProjectCwds().has("/projects/project-002")).toBe(false);

    await userEvent.type(reopenedSearch, "project-001");
    await expect.element(page.getByText("project-001")).toBeVisible();
    await userEvent.clear(reopenedSearch);
    await expect.element(page.getByText("project-095")).toBeVisible();

    await userEvent.keyboard("{ArrowDown}{Shift>}{Enter}{/Shift}");
    await vi.waitFor(() =>
      expect(useUiStateStore.getState().sidebarProjectScopeKeys).toEqual([
        "local:/projects/project-095",
        "local:/projects/project-096",
      ]),
    );
    await expect.element(reopenedSearch).toBeVisible();
  });

  it("only re-renders affected thread rows when switching threads", async () => {
    // Keep visibility subscriptions fixed while counting route-driven renders.
    using _observer = stubGlobal("IntersectionObserver", undefined);
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarWorkingShelfEnabled: false });

    const activeProject = project("active");
    const threads = ["aa", "ba", "ca", "da"].map((activeOrderKey, index) => ({
      ...threadShell(activeProject.id, index),
      activeOrderKey,
    }));
    const keys = threads.map((thread) =>
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    );
    const settledThread = threads[1]!;
    const selection = useThreadSelectionStore.getState();
    selection.clearSelection();
    stack.defer(() => selection.clearSelection());
    stack.defer(() => ThreadUndo.invalidate("settle", keys[1]!));

    const settle = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReset();
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(useOrchestrationCommand).mockReturnValue(settle);
    vi.mocked(readThreadShell).mockImplementation((ref) =>
      ref.threadId === settledThread.id && settle.mock.calls.length > 0
        ? { ...settledThread, settledOverride: "settled", settledAt: settledThread.createdAt }
        : (threads.find((thread) => thread.id === ref.threadId) ?? null),
    );
    stack.defer(() => {
      vi.mocked(useNowMinute).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
      vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
      vi.mocked(useOrchestrationCommand).mockReset();
      vi.mocked(readThreadShell).mockReset();
    });

    const root = createRootRoute({
      component: () => (
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      ),
    });
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/" }),
        createRoute({ getParentRoute: () => root, path: "/$environmentId/$threadId" }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/local/thread-0"] }),
      disableGlobalCatchBoundary: true,
    });
    vi.mocked(useThreadRunningTerminalIds).mockClear();
    await using screen = await render(
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>,
      {
        // The sidebar needs real route params for each navigation.
        router: false,
      },
    );
    const row = (index: number) =>
      page.elementLocator(screen.container.querySelector(`[data-sidebar-row="${keys[index]}"]`)!);
    const unaffectedRowRenders = () =>
      vi.mocked(useThreadRunningTerminalIds).mock.calls.filter(([ref]) => {
        return ref.threadId === threads[2]!.id || ref.threadId === threads[3]!.id;
      }).length;
    await expect.element(row(0)).toHaveAttribute("aria-current", "page");
    const beforeSwitch = unaffectedRowRenders();
    expect(beforeSwitch).toBeGreaterThan(0);

    await userEvent.click(screen.getByText("Thread 1", { exact: true }));
    await expect.element(row(1)).toHaveAttribute("aria-current", "page");
    expect(unaffectedRowRenders() - beforeSwitch, "unaffected row renders").toBe(0);

    const modifier = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    await userEvent.click(screen.getByText("Thread 3", { exact: true }), { modifiers: [modifier] });
    expect(useThreadSelectionStore.getState().selectedThreadKeys).toEqual(
      new Set([keys[1], keys[3]]),
    );
    expect(router.state.location.pathname).toBe("/local/thread-1");

    await act(() => selection.clearSelection());
    await userEvent.click(row(1).getByRole("button", { name: "Settle thread", exact: true }));
    expect(settle).toHaveBeenCalledExactlyOnceWith({
      environmentId: settledThread.environmentId,
      input: { threadId: settledThread.id },
    });
    await expect.element(row(2)).toHaveAttribute("aria-current", "page");
  });

  it("only re-renders the search results whose highlight changes", async () => {
    // Keep visibility subscriptions fixed while counting highlight-driven renders.
    using _observer = stubGlobal("IntersectionObserver", undefined);
    using stack = new DisposableStack();
    const activeProject = project("active");
    const threads = Array.from({ length: 6 }, (_, index) => threadShell(activeProject.id, index));
    vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    stack.defer(() => {
      vi.mocked(useNowMinute).mockReset();
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    using _timers = fakeTimers();
    const search = screen.getByRole("combobox", { name: "Search threads" });
    await userEvent.fill(search, "Threa");
    const results = screen
      .getByRole("listbox", { name: "Thread search results" })
      .getByRole("option");
    await expect.element(results).toHaveLength(6);
    await expect.element(results.nth(0)).toHaveAttribute("aria-selected", "true");
    // The message search debounce renders the sidebar once; polling assertions advance fake
    // timers, so finish it before counting.
    vi.advanceTimersByTime(1_000);
    const untouched = new Set(threads.slice(4).map((thread) => thread.id));
    const rendersOfUntouched = () =>
      vi
        .mocked(useThreadRunningTerminalIds)
        .mock.calls.filter(([ref]) => ref.threadId !== null && untouched.has(ref.threadId)).length;

    vi.mocked(useThreadRunningTerminalIds).mockClear();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(results.nth(1)).toHaveAttribute("aria-selected", "true");
    // The first move renders the sidebar once, to lock the message order.
    vi.mocked(useQuietThreadShells).mockClear();
    await userEvent.hover(results.nth(2));
    await expect.element(results.nth(2)).toHaveAttribute("aria-selected", "true");
    expect(
      rendersOfUntouched(),
      "redundant search result renders while the highlight moved between other rows",
    ).toBe(0);

    await userEvent.keyboard("{ArrowDown}");
    await expect.element(results.nth(3)).toHaveAttribute("aria-selected", "true");
    expect(useQuietThreadShells, "sidebar renders while the highlight moved").toHaveBeenCalledTimes(
      0,
    );

    vi.mocked(useThreadRunningTerminalIds).mockClear();
    await userEvent.fill(search, "Thread");
    await expect.element(results.nth(0)).toHaveAttribute("aria-selected", "true");
    expect(rendersOfUntouched(), "redundant search result renders while typing").toBe(0);
  });
});

describe("sidebar settle sweep", () => {
  // regression: #53960 dragging off the Settle button into the chat pane settled every row the cursor's y crossed
  it("settles nothing when the press is released outside the sidebar", async () => {
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarWorkingShelfEnabled: false });

    const activeProject = project("active");
    const threads = ["aa", "ba", "ca", "da"].map((activeOrderKey, index) => ({
      ...threadShell(activeProject.id, index),
      activeOrderKey,
    }));
    const keys = threads.map((thread) =>
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    );
    stack.defer(() => {
      for (const key of keys) ThreadUndo.invalidate("settle", key);
    });
    const settle = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(useOrchestrationCommand).mockReturnValue(settle);
    stack.defer(() => {
      vi.mocked(useProjects).mockReset();
      vi.mocked(useQuietThreadShells).mockReset();
      vi.mocked(useServerConfigEnvironmentIds).mockReset();
      vi.mocked(readEnvironmentServerConfigLoaded).mockReset();
      vi.mocked(useOrchestrationCommand).mockReset();
    });

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
      { router: "/" },
    );
    const rowAt = (index: number) =>
      screen.container.querySelector<HTMLElement>(`[data-sidebar-row="${keys[index]}"]`)!;
    await expect.element(page.elementLocator(rowAt(3))).toBeInTheDocument();
    const button = rowAt(0).querySelector<HTMLElement>('button[aria-label="Settle thread"]')!;
    const start = button.getBoundingClientRect();
    const outsideX = rowAt(0).getBoundingClientRect().right + 400;
    const pointer = (type: string, x: number, y: number, buttons: number) =>
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        button: 0,
        buttons,
        clientX: x,
        clientY: y,
      });

    await act(() => {
      button.dispatchEvent(pointer("pointerdown", start.x + 4, start.y + 4, 1));
      document.dispatchEvent(pointer("pointermove", outsideX, start.y + 4, 1));
      const below = rowAt(2).getBoundingClientRect();
      document.dispatchEvent(pointer("pointermove", outsideX, below.y + 10, 1));
      document.dispatchEvent(pointer("pointerup", outsideX, below.y + 10, 0));
    });

    expect(settle).not.toHaveBeenCalled();
  });
});

describe("sidebar thread click", () => {
  // regression: #40715 macOS counts quick clicks on different rows, so the next row got detail 2 and was ignored
  it("opens another thread when the click arrives with a double-click count", async () => {
    const activeProject = project("active");
    const threads = [threadShell(activeProject.id, 0), threadShell(activeProject.id, 1)];
    const routeThreadRef: ScopedThreadRef = {
      environmentId: activeProject.environmentId,
      threadId: threads[0]!.id,
    };
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef: routeThreadRef });
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: {
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
      },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef,
    });
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
      { router: "/local/thread-0" },
    );
    const navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);

    const openRow = screen.getByText("Thread 0").first().element();
    await act(() => {
      openRow.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }),
      );
    });
    expect(navigate).not.toHaveBeenCalled();

    const row = screen.getByText("Thread 1").first().element();
    await act(() => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 2 }));
    });

    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ threadId: "thread-1" }) }),
    );
  });
});

describe("sidebar settled pagination", () => {
  it("retries a failed page without revealing another one", async () => {
    // Threads below `loaded` are listed; a page past them fails while `failing` is set.
    let loaded = 0;
    let failing = false;
    const originalShelf = vi.mocked(shelfHooks.useOlderSettledShelf).getMockImplementation()!;
    using _shelf = vi.spyOn(shelfHooks, "useOlderSettledShelf").mockImplementation((input) => {
      const [, setVersion] = useState(0);
      if (!failing) loaded = Math.max(loaded, input.visibleCount);
      return {
        ...originalShelf(input),
        isListed: (thread) => Number(thread.id.split("-")[1]) < loaded,
        failed: input.visibleCount > loaded,
        retry: () => {
          if (input.visibleCount <= loaded) return;
          failing = false;
          setVersion((version) => version + 1);
        },
      };
    });
    const activeProject = project("active");
    const threads = Array.from({ length: 70 }, (_, index) =>
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make(`settled-${String(index).padStart(2, "0")}`),
        title: `Settled thread ${index}`,
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-row="shelf:settled"]',
    )!;
    if (shelf.getAttribute("aria-expanded") === "false") await act(() => shelf.click());
    const settledRows = () =>
      screen.container.querySelectorAll(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      ).length;
    const retryButton = screen.getByRole("button", {
      name: "Could not load older threads. Retry",
      exact: true,
    });
    const moreButton = screen.getByRole("button", { name: /^Show \d+ more$/ });

    await expect.element(moreButton).toBeInTheDocument();
    expect(settledRows()).toBe(10);

    failing = true;
    await act(() => (moreButton.element() as HTMLButtonElement).click());
    await expect.element(retryButton).toBeInTheDocument();
    expect(settledRows()).toBe(10);
    await act(() => (retryButton.element() as HTMLButtonElement).click());
    await expect.element(moreButton).toBeInTheDocument();
    expect(settledRows()).toBe(35);
  });

  // regression: #55393 one offline environment's failed page blocked revealing rows other environments already loaded
  it("reveals loaded rows while another environment's page has failed", async () => {
    const originalShelf = vi.mocked(shelfHooks.useOlderSettledShelf).getMockImplementation()!;
    using _shelf = vi.spyOn(shelfHooks, "useOlderSettledShelf").mockImplementation((input) => ({
      ...originalShelf(input),
      isListed: () => true,
      failed: true,
      retry: () => {},
    }));
    const activeProject = project("active");
    const threads = Array.from({ length: 70 }, (_, index) =>
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make(`settled-${String(index).padStart(2, "0")}`),
        title: `Settled thread ${index}`,
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-row="shelf:settled"]',
    )!;
    if (shelf.getAttribute("aria-expanded") === "false") await act(() => shelf.click());
    const settledRows = () =>
      screen.container.querySelectorAll(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      ).length;
    const more = () =>
      screen.container.querySelector<HTMLButtonElement>('[data-sidebar-row="settled:more"]')!;
    await expect.poll(() => more()).not.toBeNull();
    expect(settledRows()).toBe(10);

    await act(() => more().click());

    await expect.poll(settledRows).toBe(35);
  });
});

describe("sidebar settled placement", () => {
  // regression: #57384 a settled thread showed in Active while its environment's config was missing
  it("keeps a settled thread in Settled while its environment's config has not loaded", async () => {
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("settled-thread"),
        title: "Settled thread",
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set());
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const shelf = () =>
      screen.container.querySelector<HTMLElement>('[data-sidebar-row="shelf:settled"]');
    await expect.poll(shelf).not.toBeNull();
    if (shelf()!.getAttribute("aria-expanded") === "false") await act(() => shelf()!.click());

    await expect
      .poll(
        () =>
          screen.container.querySelectorAll(
            '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
          ).length,
      )
      .toBe(1);
  });

  // regression: #61399 Settled rows drew the project icon after the layout hid it
  it("hides the project icon on a settled row when the layout hides it", async () => {
    const previousSettings = getClientSettings();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: { hidden: ["projectIcon"] },
    });
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("settled-thread"),
        title: "Settled thread",
        settledOverride: "settled",
        settledAt: "2026-01-01T00:00:00.000Z",
      }),
    ]);
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    await using _restore = {
      [Symbol.asyncDispose]: async () => __setClientSettingsForTests(previousSettings),
    };
    const shelf = () =>
      screen.container.querySelector<HTMLElement>('[data-sidebar-row="shelf:settled"]');
    await expect.poll(shelf).not.toBeNull();
    if (shelf()!.getAttribute("aria-expanded") === "false") await act(() => shelf()!.click());
    const settledRow = () =>
      screen.container.querySelector<HTMLElement>(
        '[data-sidebar-parent="shelf:settled"][data-sidebar-row]:not([data-sidebar-row="settled:more"])',
      );
    await expect.poll(settledRow).not.toBeNull();

    expect(settledRow()!.querySelector('[data-slot="project-monogram"]')).toBeNull();
  });
});

async function useDesktopViewport() {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  return { [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height) };
}

/** Elements that poke out of the card, which would paint over the card next to it. */
function overflowingParts(card: HTMLElement) {
  const box = card.getBoundingClientRect();
  return [...card.querySelectorAll<HTMLElement>("*")].flatMap((node) => {
    const rect = node.getBoundingClientRect();
    const past = Math.max(
      rect.right - box.right,
      box.left - rect.left,
      rect.bottom - box.bottom,
      box.top - rect.top,
    );
    return rect.width > 0 && rect.height > 0 && past > 0.5
      ? [`${Math.round(past)}px ${node.outerHTML.slice(0, 60)}`]
      : [];
  });
}

describe("sidebar thread card layout", () => {
  const states = ["plain", "long", "linked", "working", "pinned"] as const;
  const RUNNING_TERMINALS = ["term-1"];
  // 各状态下的整行高度，按上面的顺序排列。
  it.each([
    { name: "default", layout: {}, heights: [66, 66, 66, 66, 66] },
    // Heights are measured back at the 16px default, so the card must scale with its contents.
    {
      name: "default, 20px interface font",
      layout: {},
      fontSize: 20,
      heights: [66, 66, 66, 66, 66],
    },
    {
      name: "everything on one line",
      layout: {
        top: [
          "projectIcon",
          "projectName",
          "title",
          "branch",
          "terminals",
          "pullRequest",
          "issues",
          "agents",
          "spacer",
          "time",
        ],
        middle: [],
        bottom: [],
        hidden: ["environment"],
      },
      heights: [28, 28, 28, 28, 28],
    },
    {
      name: "fixed height",
      layout: {
        top: ["projectIcon", "projectName", "spacer"],
        middle: ["title"],
        bottom: ["branch", "spacer", "agents"],
        // An older layout that kept only one line still means a fixed height.
        keep: ["bottom"],
      },
      heights: [66, 66, 66, 66, 66],
    },
    {
      // A kept line with nothing on it still folds.
      name: "fixed height, title on top, empty middle",
      layout: {
        top: ["projectIcon", "title", "time"],
        middle: [],
        bottom: ["branch", "spacer", "pullRequest", "agents"],
        hidden: ["projectName", "terminals", "issues"],
        keep: ["middle", "bottom"],
      },
      heights: [44, 44, 44, 44, 44],
    },
    {
      name: "fixed height with only the title",
      layout: {
        top: [],
        middle: ["title"],
        bottom: [],
        hidden: [
          "projectIcon",
          "projectName",
          "branch",
          "agents",
          "environment",
          "terminals",
          "subagents",
          "pullRequest",
          "issues",
        ],
        keep: ["middle", "bottom"],
      },
      heights: [50, 50, 50, 50, 50],
    },
    {
      name: "fixed height with only agents under the title",
      layout: {
        top: ["projectIcon", "projectName"],
        middle: ["title"],
        bottom: ["spacer", "agents"],
        hidden: ["branch", "terminals", "pullRequest", "issues", "time"],
        keep: ["middle", "bottom"],
      },
      heights: [66, 66, 66, 66, 66],
    },
    {
      // The time keeps a sparse card's last line, so that line never folds.
      name: "time on the bottom line",
      layout: {
        top: ["projectIcon", "projectName"],
        middle: ["title"],
        bottom: ["branch", "spacer", "time"],
      },
      heights: [66, 66, 66, 66, 66],
    },
    {
      // Under Fit, only the long title takes a second line; the hint stays at one line.
      name: "title wrapping onto two lines",
      layout: { middle: ["title:wrap"] },
      heights: [66, 86, 66, 66, 66],
      reserved: [66, 66, 66, 66, 66],
    },
    {
      // Same height reserves the second line on every card.
      name: "title wrapping, same height",
      layout: { middle: ["title:wrap"], keep: ["middle", "bottom"] },
      heights: [86, 86, 86, 86, 86],
    },
    {
      // On the top line hover controls narrow the title, so it reserves both lines to not jump.
      name: "title wrapping on the top line",
      layout: {
        top: ["projectIcon", "title:wrap", "time"],
        middle: [],
        bottom: ["environment:wide", "spacer", "pullRequest", "agents"],
        hidden: ["projectName"],
      },
      heights: [64, 64, 64, 64, 64],
    },
    {
      // With the time hidden, a status still shows, at the end of the top line.
      name: "time hidden",
      layout: {
        top: ["projectIcon", "projectName", "spacer"],
        middle: ["title"],
        bottom: ["branch", "spacer", "terminals", "pullRequest", "issues", "agents"],
        hidden: ["time"],
      },
      heights: [66, 66, 66, 66, 66],
    },
    {
      // A time that ends the top line sits in the status slot, even after agents fold into it.
      name: "title on top, agents folding into its line",
      layout: {
        top: ["projectIcon", "title", "time"],
        middle: [],
        bottom: ["branch", "agents"],
        hidden: ["projectName", "terminals", "pullRequest", "issues", "environment"],
      },
      heights: [28, 44, 44, 44, 44],
    },
    {
      name: "compact forms",
      layout: {
        top: ["projectIcon", "projectName", "branch:compact", "spacer", "time"],
        middle: ["title", "environment:compact"],
        bottom: ["terminals", "pullRequest", "issues", "spacer", "agents"],
      },
      heights: [50, 50, 66, 50, 50],
    },
    {
      name: "empty middle, title on the bottom line",
      layout: {
        top: ["projectIcon", "projectName", "spacer", "time"],
        middle: [],
        bottom: ["title", "branch", "pullRequest", "issues", "agents"],
      },
      heights: [48, 48, 48, 48, 48],
    },
    // Threads on two machines show the environment; the long thread lives on the second one.
    {
      name: "two environments, wide environment on the bottom line",
      layout: {
        top: ["projectIcon", "projectName", "spacer", "time"],
        middle: ["title"],
        bottom: ["environment:wide", "branch", "spacer", "pullRequest", "issues", "agents"],
      },
      heights: [66, 66, 66, 66, 66],
      environments: 2,
    },
    {
      name: "two environments, wide environment crowding the title's line",
      layout: {
        top: ["projectIcon", "title", "environment:wide", "spacer", "time"],
        middle: [],
        bottom: ["branch", "spacer", "pullRequest", "agents"],
      },
      heights: [28, 44, 44, 44, 44],
      environments: 2,
    },
  ])("$name: every card fits the height it reserves", async (row) => {
    const { layout, heights } = row;
    const environments = "environments" in row ? row.environments : 1;
    const scale = ("fontSize" in row ? row.fontSize : 16) / 16;
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const root = document.documentElement;
    const previousFontSize = root.style.fontSize;
    root.style.fontSize = `${16 * scale}px`;
    stack.defer(() => {
      root.style.fontSize = previousFontSize;
    });
    const style = document.createElement("style");
    style.textContent = appCss;
    document.head.append(style);
    stack.defer(() => style.remove());
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, sidebarRowLayout: layout });
    const shortProject = project("web");
    const longName = "a-project-name-long-enough-to-crowd-any-line-it-is-placed-on";
    const remoteId = EnvironmentId.make("remote");
    const remoteLabel = "Studio Mac mini in the back office";
    const longProject = {
      ...project("long"),
      title: longName,
      ...(environments === 2 && { environmentId: remoteId }),
    };
    const environmentId = shortProject.environmentId;
    vi.mocked(useEnvironmentIdentities).mockReturnValue([
      { environmentId, label: "This Mac" },
      ...(environments === 2 ? [{ environmentId: remoteId, label: remoteLabel }] : []),
    ]);
    stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
    const thread = (state: (typeof states)[number]) =>
      makeThreadFixture({
        environmentId: state === "long" ? longProject.environmentId : environmentId,
        id: ThreadId.make(`thread-${state}`),
        projectId: state === "long" ? longProject.id : shortProject.id,
        title:
          state === "long"
            ? "A thread title long enough that it can never fit on one sidebar line at all"
            : `Thread ${state}`,
        branch:
          state === "long"
            ? "feature/a-branch-name-long-enough-to-crowd-the-line-it-sits-on-too"
            : state === "plain"
              ? null
              : "fix/login",
        pinnedAt: state === "pinned" ? "2026-01-01T00:00:00.000Z" : null,
        ...(state === "working" && {
          runtime: {
            status: "running" as const,
            activeRunId: null,
            providerInstanceId: ProviderInstanceId.make("codex"),
            providerName: "Codex",
            lastError: null,
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        }),
        ...(state === "linked" && {
          pullRequests: [
            {
              host: "github.com",
              repository: "pingdotgg/t3code",
              number: 4242,
              url: "https://github.com/pingdotgg/t3code/pull/4242",
              source: "manual" as const,
              linkedAt: "2026-01-01T00:00:00.000Z",
              snapshot: null,
              stack: null,
            },
          ],
          issues: [
            {
              tracker: IssueTrackerKind.make("linear"),
              host: "linear.app",
              scope: "example",
              key: "ABCDE-1234",
              projectId: shortProject.id,
              url: "https://linear.app/example/issue/ABCDE-1234",
              source: "manual" as const,
              linkedAt: "2026-01-01T00:00:00.000Z",
              displayKey: "ABCDE-1234",
              title: "Login redirect loops",
            },
          ],
        }),
      });
    vi.mocked(useThreadRunningTerminalIds).mockImplementation(({ threadId }) =>
      threadId === ThreadId.make("thread-linked") ? RUNNING_TERMINALS : [],
    );
    stack.defer(() => vi.mocked(useThreadRunningTerminalIds).mockRestore());
    // A server config is what lets rows show linked pull requests and issues.
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([environmentId, remoteId]));
    vi.mocked(useProjects).mockReturnValue([shortProject, longProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue(states.map(thread));
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId, projectId: shortProject.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });
    await using screen = await render(
      <SidebarProvider>
        {/* The app sidebar's width, so crowded lines have to fit it. */}
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );
    const working = screen.getByRole("button", { name: "Working 1" });
    if (working.element().getAttribute("aria-expanded") !== "true") await userEvent.click(working);
    for (const state of states) {
      await expect.element(screen.getByText(thread(state).title).first()).toBeVisible();
    }
    if (!("hidden" in layout && layout.hidden.includes("pullRequest"))) {
      await expect.element(screen.getByRole("link", { name: /PR #4242/ })).toBeInTheDocument();
    }
    for (const [index, state] of states.entries()) {
      const item = screen.container.querySelector<HTMLElement>(
        `[data-thread-item$="thread-${state}"]`,
      )!;
      const card = item.querySelector<HTMLElement>("[data-testid=sidebar-row-card] > div")!;
      const reserved =
        Number.parseFloat(getComputedStyle(item).containIntrinsicSize.replace("auto ", "")) / scale;
      expect(Math.round(item.getBoundingClientRect().height / scale), state).toBe(heights[index]);
      expect(reserved, `${state} reserved`).toBe(
        ("reserved" in row ? row.reserved : heights)[index],
      );
      expect(overflowingParts(card), state).toEqual([]);
      const issueKey = card.querySelector<HTMLElement>(
        '[aria-label^="Issue ABCDE-1234"] span > span',
      );
      if (issueKey) {
        const button = issueKey.closest("button")!;
        const siblings = [...button.parentElement!.children].filter((child) => child !== button);
        // Past its old 64px cap (78px with the icon) the key takes only room the line's other
        // text leaves over.
        const grown = button.getBoundingClientRect().width / scale - 78;
        const clippedText = siblings.filter(
          (child) =>
            child.classList.contains("basis-0") &&
            [child, ...child.querySelectorAll("*")].some(
              (node) => node.scrollWidth > node.clientWidth,
            ),
        );
        if (clippedText.length > 0)
          expect(grown, `${state}: issue key took a label's room`).toBeLessThan(1.5);
        // And it is clipped only when it got at least the spacers' share of that room.
        if (issueKey.scrollWidth > issueKey.clientWidth) {
          const freeRoom = siblings
            .filter((child) => child.classList.contains("flex-1"))
            .reduce((sum, child) => sum + child.getBoundingClientRect().width / scale, 0);
          expect(freeRoom, `${state}: issue key clipped beside free room`).toBeLessThanOrEqual(
            Math.max(grown, 0) + 1,
          );
        }
      }
      if ("top" in layout && layout.top.at(-1) === "time") {
        const inlineTime = card.querySelector(":scope > div:first-child > .tabular-nums");
        expect(inlineTime, `${state}: time outside the status slot`).toBeNull();
      }
      if (state === "working") {
        // The status takes the time's place: on its line, or the top line when the time is hidden.
        const timeLine =
          (["middle", "bottom"] as const).find(
            (line) =>
              line in layout && (layout as Record<string, string[]>)[line]!.includes("time"),
          ) ?? "top";
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
        let working: Node | null = null;
        while (working === null && walker.nextNode()) {
          if (walker.currentNode.textContent === "Working") working = walker.currentNode;
        }
        const lines = [...card.children];
        const statusLine = lines.findIndex((line) => line.contains(working));
        expect(statusLine, "working: line holding the status").toBe(
          timeLine === "top" ? 0 : timeLine === "bottom" ? lines.length - 1 : 1,
        );
      }
      // The environment shows wherever the layout places it, as on main, even with one machine.
      const resolved = resolveSidebarRowLayout(layout);
      const placesEnvironment = (["top", "middle", "bottom"] as const).some((line) =>
        resolved[line].some((token) => token.id === "environment"),
      );
      const environmentLabel = state === "long" && environments === 2 ? remoteLabel : "This Mac";
      const showsEnvironment =
        card.querySelector(`[aria-label="${environmentLabel}"]`) !== null ||
        card.textContent?.includes(environmentLabel) === true;
      expect(showsEnvironment, `${state}: environment shown`).toBe(placesEnvironment);
      const title = screen.getByText(thread(state).title, { exact: true }).first().element();
      expect(title.getBoundingClientRect().width, state).toBeGreaterThan(0);
      // Hover swaps the status label for the row's controls.
      await userEvent.hover(card);
      expect(overflowingParts(card), `${state} hovered`).toEqual([]);
    }
  });

  it("shows the running subagents badge on a Working thread with no pending background tasks", async () => {
    await using _viewport = await useDesktopViewport();
    using stack = new DisposableStack();
    const previousSettings = getClientSettings();
    stack.defer(() => __setClientSettingsForTests(previousSettings));
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
    const proj = project("t3code");
    const workingWithSubagents = makeThreadFixture({
      environmentId: proj.environmentId,
      id: ThreadId.make("thread-working-subagents"),
      projectId: proj.id,
      title: "J: Three-Tier Telemetry Privacy Audit",
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-active"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "codex",
        lastError: null,
        updatedAt: "2026-06-20T00:05:00.000Z",
      },
      latestRun: {
        runId: RunId.make("run-active"),
        status: "running",
        requestedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      pendingBackgroundTasks: [],
      runningSubagentCount: 4,
    });
    const workingWithoutSubagents = makeThreadFixture({
      environmentId: proj.environmentId,
      id: ThreadId.make("thread-working-solo"),
      projectId: proj.id,
      title: "Solo working thread",
      runtime: {
        status: "running",
        activeRunId: RunId.make("run-solo"),
        providerInstanceId: ProviderInstanceId.make("codex"),
        providerName: "codex",
        lastError: null,
        updatedAt: "2026-06-20T00:05:00.000Z",
      },
      latestRun: {
        runId: RunId.make("run-solo"),
        status: "running",
        requestedAt: "2026-06-20T00:00:00.000Z",
        startedAt: "2026-06-20T00:00:00.000Z",
        completedAt: null,
        assistantMessageId: null,
      },
      pendingBackgroundTasks: [],
    });

    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      workingWithSubagents,
      workingWithoutSubagents,
    ]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const workingToggle = screen.getByRole("button", { name: /^Working\s*2$/ });
    if (workingToggle.element().getAttribute("aria-expanded") !== "true") {
      await userEvent.click(workingToggle);
    }

    const withBadgeRow = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-section="working"][data-thread-item$="thread-working-subagents"]',
    )!;
    const withoutBadgeRow = screen.container.querySelector<HTMLElement>(
      '[data-sidebar-section="working"][data-thread-item$="thread-working-solo"]',
    )!;
    expect(withBadgeRow).toBeVisible();
    expect(withBadgeRow.textContent).toContain(workingWithSubagents.title);
    expect(withoutBadgeRow).toBeVisible();
    expect(withoutBadgeRow.textContent).toContain(workingWithoutSubagents.title);

    const badge = withBadgeRow.querySelector('[role="img"][aria-label="4 subagents running"]');
    await vi.waitFor(() => {
      expect(withBadgeRow.querySelector('[data-run-phase="running"]')).not.toBeNull();
    });
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("4");
    expect(withoutBadgeRow.querySelector('[role="img"][aria-label*="subagent"]')).toBeNull();
  });
});

describe("sidebar thread group collapse", () => {
  // regression: #51884 toggling a group in Snoozed collapsed the same group in Active above it
  it("expands a group in Snoozed without collapsing it in Active", async () => {
    using stack = new DisposableStack();
    for (const key of ["t3code:sidebar:collapsed-groups", "t3code:sidebar:snoozed-expanded"]) {
      const previous = window.localStorage.getItem(key);
      stack.defer(() =>
        previous === null
          ? window.localStorage.removeItem(key)
          : window.localStorage.setItem(key, previous),
      );
    }
    window.localStorage.removeItem("t3code:sidebar:collapsed-groups");
    window.localStorage.setItem("t3code:sidebar:snoozed-expanded", "true");

    const proj = project("t3code");
    const group = { id: "shared-group", name: "Shared Group" };
    const thread = (id: string, snoozed: boolean) =>
      makeThreadFixture({
        environmentId: proj.environmentId,
        id: ThreadId.make(id),
        projectId: proj.id,
        title: id,
        group,
        ...(snoozed
          ? { snoozedAt: "2026-01-01T00:00:00.000Z", snoozedUntil: "2099-01-01T00:00:00.000Z" }
          : {}),
      });

    vi.mocked(useProjects).mockReturnValue([proj]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      thread("active-1", false),
      thread("active-2", false),
      thread("snoozed-1", true),
      thread("snoozed-2", true),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(new Set([proj.environmentId]));
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    vi.mocked(useHandleNewThread).mockReturnValue({
      activeDraftThread: null,
      activeThread: null,
      defaultProjectRef: { environmentId: proj.environmentId, projectId: proj.id },
      defaultProjectFallbackReady: true,
      handleNewThread: vi.fn().mockResolvedValue(null),
      routeDraftId: null,
      routeThreadRef: null,
    });

    await using screen = await render(
      <SidebarProvider>
        <div className="flex w-64 min-w-0 flex-col overflow-hidden">
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </div>
      </SidebarProvider>,
    );

    const heading = (section: string) =>
      screen.container.querySelector<HTMLButtonElement>(
        `button[data-sidebar-row="group:${section}:shared-group"]`,
      )!;
    await expect.element(heading("snoozed")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(heading("snoozed"));
    await expect.element(heading("snoozed")).toHaveAttribute("aria-expanded", "true");
    expect(heading("active").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("sidebar thread group rows", () => {
  // regression: #62559 grouped rows drew the project icon after the layout hid it
  it("hides the project icon on a grouped row when the layout hides it", async () => {
    const previousSettings = getClientSettings();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      sidebarRowLayout: { hidden: ["projectIcon"] },
    });
    await using _restore = {
      [Symbol.asyncDispose]: async () => __setClientSettingsForTests(previousSettings),
    };
    const activeProject = project("active");
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([
      makeThreadFixture({
        environmentId: activeProject.environmentId,
        projectId: activeProject.id,
        id: ThreadId.make("grouped-thread"),
        title: "Grouped thread",
        group: { id: "icon-group", name: "Icon group" },
      }),
    ]);
    vi.mocked(useServerConfigEnvironmentIds).mockReturnValue(
      new Set([activeProject.environmentId]),
    );
    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );
    const groupedRow = () =>
      screen.container.querySelector<HTMLElement>('[data-testid="sidebar-row-outline"]');
    await expect.poll(groupedRow).not.toBeNull();

    expect(groupedRow()!.querySelector('[data-slot="project-monogram"]')).toBeNull();
  });
});

describe("sidebar thread hover card", () => {
  it("lays a right-to-left machine name out right to left", async () => {
    using stack = new DisposableStack();
    const activeProject = project("active");
    const machineName = "حاسوب المكتب الرئيسي في الطابق الثاني";
    vi.mocked(useProjects).mockReturnValue([activeProject]);
    vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(activeProject.id, 0)]);
    vi.mocked(useEnvironmentIdentities).mockReturnValue([
      { environmentId: activeProject.environmentId, label: machineName },
    ]);
    stack.defer(() => vi.mocked(useEnvironmentIdentities).mockRestore());
    await using screen = await render(
      <SharedTooltipProvider>
        <SidebarProvider>
          <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
        </SidebarProvider>
      </SharedTooltipProvider>,
    );

    await userEvent.hover(screen.getByText("Thread 0").first());

    const cardLine = () =>
      Array.from(document.querySelectorAll('[data-slot="tooltip-popup"] .truncate')).find(
        (element) => element.textContent === machineName,
      );
    await expect.poll(() => cardLine()?.getAttribute("dir")).toBe("rtl");
  });
});

describe("sidebar thread project name", () => {
  // regression: #57096 a thread in a repository's subfolder project showed the repository's name
  it("names a subfolder project, not its repository group, on the thread row", async () => {
    const repositoryIdentity = {
      canonicalKey: "github.com/example-org/demo-repo",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "https://github.com/example-org/demo-repo.git",
      },
      provider: SourceControlProviderKind.make("github"),
      owner: "example-org",
      name: "demo-repo",
      displayName: "example-org/demo-repo",
      rootPath: "/projects/demo-repo",
    };
    const root = {
      ...project("demo-repo"),
      workspaceRoot: "/projects/demo-repo",
      repositoryIdentity,
    };
    const storefront = {
      ...project("storefront"),
      workspaceRoot: "/projects/demo-repo/apps/storefront",
      repositoryIdentity,
    };
    vi.mocked(useProjects).mockReturnValue([root, storefront]);
    vi.mocked(useQuietThreadShells).mockReturnValue([threadShell(storefront.id, 0)]);
    vi.mocked(useThreadRouteTarget).mockReturnValue(null);

    await using screen = await render(
      <SidebarProvider>
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>,
    );

    await expect.element(screen.getByText("Thread 0").first()).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Thread 0, storefront" }))
      .toBeInTheDocument();
  });
});
