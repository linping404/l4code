import { projectMonogram } from "@t3tools/shared/projectMonogram";
import { expect, it } from "vite-plus/test";
import { deriveProjectIdentity } from "./projectIdentity";
import { assignProjectAnimals, PROJECT_ANIMALS } from "./projectAnimals";

it.each([
  ["2025-02_MailServer", "MS"],
  ["2025-02_PDFStore", "PS"],
  ["2025-03_T3Example", "T3"],
  ["2025-02_XML", "XM"],
  ["26_11_PDFStore", "PS"],
  ["20261214_MailServer", "MS"],
  ["261214_项目文档", "项"],
  [" 2026-12-14 web2 app ", "W2"],
])("skips the date when deriving initials for %s", (name, initials) => {
  expect(deriveProjectIdentity(name).monogram).toBe(initials);
});

it.each([
  "OpenDemo",
  "XML",
  "T3Example",
  "2026-13_App",
  "1203_Web",
  "2026-12-14",
  "2025-02_🎨",
  "",
])("keeps native initials for %s without a dated project name", (name) => {
  expect(deriveProjectIdentity(name).monogram).toBe(projectMonogram(name));
});

it("keeps saved animals when projects reorder, disappear, return or exceed capacity", () => {
  const keys = Array.from({ length: 48 }, (_, i) => `project-${i}`);
  const allocate = (list: string[], saved: Readonly<Record<string, string>>) =>
    assignProjectAnimals(
      { checkouts: new Map(list.map((key) => [key, [key]])), reserved: new Set<string>() },
      saved,
    );
  const initial = allocate(keys.slice(0, 30), {});
  expect(new Set(Object.values(initial)).size).toBe(30);
  const offline = allocate(keys.slice(12), initial);
  expect(new Set(Object.values(offline))).toEqual(new Set(PROJECT_ANIMALS));
  const full = allocate(["added-later", ...keys.toReversed()], offline);
  expect(full).toMatchObject(initial);
  expect(full["added-later"]).toBeUndefined();
  const split = allocate([...keys, "split"], { ...full, split: "🦊" });
  expect(split["split"]).toBeUndefined();
  const replacement = allocate(["added-later", ...keys.slice(1)], full);
  expect(replacement["added-later"]).toBe(initial["project-0"]);
  expect(replacement["project-0"]).toBeUndefined();
});

it("keeps the original checkout's animal when another folder clones its former remote", () => {
  const checkouts = new Map([
    ["new-remote", ["original"]],
    ["former-remote", ["clone"]],
  ]);
  const saved = { original: "🦊", "former-remote": "🦊" };
  const assigned = assignProjectAnimals({ checkouts, reserved: new Set() }, saved);
  expect(assigned["new-remote"]).toBe("🦊");
  expect(assigned["former-remote"]).toBe("🐳");
  expect(assignProjectAnimals({ checkouts, reserved: new Set() }, assigned)).toBe(assigned);
});

it("rejects unknown and duplicate animals and leaves manually chosen emoji alone", () => {
  const checkouts = new Map(["A", "B", "C", "D"].map((key) => [key, [key]]));
  const assigned = assignProjectAnimals(
    { checkouts, reserved: new Set(["🦊", "🐿"]) },
    { A: "🐳", B: "🐳", C: "🍎", D: "🐿️" },
  );
  expect(assigned.A).toBe("🐳");
  expect(new Set(Object.values(assigned)).size).toBe(4);
  for (const animal of Object.values(assigned)) {
    expect(PROJECT_ANIMALS).toContain(animal);
    expect(["🦊", "🐿️"]).not.toContain(animal);
  }
});
