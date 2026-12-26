import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";
import { ProjectAnimalProvider } from "./ProjectAnimalProvider";
import "../index.css";

const state = vi.hoisted(() => ({
  grouping: "repository" as ClientSettings["sidebarProjectGroupingMode"],
  projects: [] as EnvironmentProject[],
  favicon: undefined as Atom.Atom<string | null> | undefined,
  faviconByCwd: new Map<string, Atom.Atom<string | null>>(),
  refresh: (() => {}) as () => void,
}));
vi.mock(import("../state/entities"), () => ({ useProjects: () => state.projects }));
vi.mock(import("../hooks/useSettings"), () => ({
  useClientSettings: <T,>(select?: (settings: ClientSettings) => T) => {
    if (!select) throw new Error("Expected a project grouping selector");
    return select({ ...DEFAULT_CLIENT_SETTINGS, sidebarProjectGroupingMode: state.grouping });
  },
}));
vi.mock(import("../state/assets"), () => ({
  projectFaviconUrlAtom: Object.assign(
    (target: { readonly cwd: string }) => {
      const byCwd = state.faviconByCwd.get(target.cwd);
      if (byCwd) return byCwd;
      if (!state.favicon) throw new Error("Favicon resource not configured");
      return state.favicon;
    },
    { refresh: { label: "project-favicon-url:refresh", run: () => Effect.void } },
  ),
  refreshProjectFaviconUrl: () => state.refresh(),
}));

it("keeps a group's animal across remounts and respects manual and image overrides", async () => {
  const registry = AtomRegistry.make();
  const legacyKey = "t3code:diy:project-animals:v1";
  const storageKey = "t3code:diy:project-animals:v2";
  const legacy = localStorage.getItem(legacyKey);
  const original = localStorage.getItem(storageKey);
  localStorage.removeItem(legacyKey);
  localStorage.removeItem(storageKey);
  state.favicon = Atom.make<string | null>(null);
  const project = (id: string): EnvironmentProject => ({
    environmentId: EnvironmentId.make("animal-test"),
    id: ProjectId.make(id),
    title: id,
    workspaceRoot: "/" + id,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  const repo = {
    canonicalKey: "github.com/example/test",
    locator: {
      source: "git-remote",
      remoteName: "origin",
      remoteUrl: "https://github.com/example/test.git",
    },
  } as const;
  const root = { ...project("root"), repositoryIdentity: repo };
  const copy = { ...project("copy"), repositoryIdentity: repo };
  const manual = { ...project("manual"), projectIcon: { kind: "emoji", emoji: "🦊" } as const };
  const image = { ...project("image"), faviconPath: "icon.svg" };
  const url =
    "data:image/svg+xml," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
  state.faviconByCwd.set(image.workspaceRoot, Atom.make<string | null>(url));
  const archived = { ...project("archived"), archivedAt: "2026-01-02T00:00:00.000Z" };
  const scratch = { ...project("scratch"), isScratch: true as const };
  state.projects = [root, copy, manual, image, archived, scratch];
  const view = () => (
    <RegistryContext value={registry}>
      <ProjectAnimalProvider>
        {state.projects.map((item) => (
          <div key={item.id} data-id={item.id}>
            <ProjectFavicon project={item} defer={item.id === copy.id} />
          </div>
        ))}
      </ProjectAnimalProvider>
    </RegistryContext>
  );
  try {
    await using screen = await render(view());
    const icon = (id: string) => screen.container.querySelector(`[data-id="${id}"]`)?.textContent;
    expect(icon("manual")).toBe("🦊");
    expect(icon("root")).toBe("🐳");
    expect(icon("copy")).toBe(icon("root"));
    expect(icon("scratch")).toBe("SH");
    expect(icon("archived")).toBe("AD");
    expect(screen.container.querySelector('[data-id="image"] img')?.getAttribute("src")).toBe(url);
    await screen.rerender(<div />);
    state.projects = [project("aaa"), manual, { ...root, title: "Renamed" }];
    await screen.rerender(view());
    expect(icon("root")).toBe("🐳");
    expect(icon("aaa")).not.toBe(icon("root"));

    await screen.rerender(<div />);
    localStorage.removeItem(storageKey);
    localStorage.setItem(
      legacyKey,
      JSON.stringify({
        "animal-test:/root": "🦊",
        "animal-test:/copy": "🐳",
        [repo.canonicalKey]: "🦋",
      }),
    );
    state.projects = [root];
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
    expect(JSON.parse(localStorage.getItem(storageKey) ?? "{}")[repo.canonicalKey]).toBe("🦊");
    await screen.rerender(<div />);
    state.projects = [copy, root];
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
    expect(icon("copy")).toBe("🦊");
    state.grouping = "separate";
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
    expect(icon("copy")).toBe("🐳");
    state.grouping = "repository";
    state.projects = [root, copy];
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
    expect(icon("copy")).toBe("🦊");
    state.projects = [project("root")];
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
    state.projects = [
      { ...root, repositoryIdentity: { ...repo, canonicalKey: "github.com/example/new" } },
    ];
    await screen.rerender(view());
    expect(icon("root")).toBe("🦊");
  } finally {
    state.grouping = "repository";
    if (legacy === null) localStorage.removeItem(legacyKey);
    else localStorage.setItem(legacyKey, legacy);
    registry.dispose();
    state.faviconByCwd.clear();
    state.projects = [];
    if (original === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, original);
  }
});

it("uses date-aware initials when no animal is assigned and honors a manual monogram", async () => {
  const registry = AtomRegistry.make();
  state.favicon = Atom.make<string | null>(null);
  const project: ProjectFaviconProject = {
    environmentId: EnvironmentId.make("test"),
    workspaceRoot: "/project",
    title: "2025-02_PDFStore",
    faviconPath: null,
    projectIcon: null,
  };
  try {
    await using screen = await render(
      <RegistryContext value={registry}>
        <ProjectFavicon project={project} />
        <ProjectFavicon
          project={{ ...project, projectIcon: { kind: "monogram", text: "20", color: "blue" } }}
        />
      </RegistryContext>,
    );
    const tiles = screen.container.querySelectorAll('[data-slot="project-monogram"] text');
    expect(Array.from(tiles, (tile) => tile.textContent)).toEqual(["PS", "20"]);
  } finally {
    registry.dispose();
  }
});

it("asks for a new URL when a remote icon's URL stops loading", async () => {
  const registry = AtomRegistry.make();
  const favicon = Atom.make<string | null>("http://127.0.0.1:9/api/assets/expired/favicon.svg");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>';
  const freshUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  state.favicon = favicon;
  state.refresh = () => registry.set(favicon, freshUrl);
  const project: ProjectFaviconProject = {
    environmentId: EnvironmentId.make("test"),
    workspaceRoot: "/project",
    title: "Project",
    faviconPath: null,
    projectIcon: null,
  };
  try {
    await using screen = await render(
      <RegistryContext value={registry}>
        <ProjectFavicon project={project} />
      </RegistryContext>,
    );
    await expect
      .poll(() => screen.container.querySelector("img:not(.hidden)")?.getAttribute("src"))
      .toBe(freshUrl);
  } finally {
    URL.revokeObjectURL(freshUrl);
    registry.dispose();
  }
});
