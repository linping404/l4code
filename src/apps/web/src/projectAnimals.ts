import { createContext } from "react";
import type { ProjectGroup } from "@t3tools/client-runtime/state/project-grouping";

export const ProjectAnimalContext = createContext<ReadonlyMap<string, string>>(new Map());

export const PROJECT_ANIMALS =
  "🦊 🐳 🦋 🐼 🐸 🐙 🐝 🦒 🐧 🐘 🐢 🦜 🦀 🦄 🐌 🐠 🐥 🐨 🦩 🐿️ 🐞 🦖 🦉 🐬 🐰 🐫 🦔 🐍 🦇 🦁 🐶 🐷 🦓 🦥 🦚 🦈 🦏 🐡 🦆 🐊 🦂 🐮 🦢 🐒 🐏 🐓 🦌 🐱".split(
    " ",
  );

export function projectAnimalCandidates(groups: readonly ProjectGroup[]) {
  const checkouts = new Map<string, string[]>();
  const reserved = new Set<string>();
  for (const group of groups) {
    if (group.archived || group.representative.isScratch) continue;
    const paths: string[] = [];
    for (const { project, physicalProjectKey } of group.members) {
      const icon = project.projectIcon;
      if (icon?.kind === "emoji") reserved.add(icon.emoji.replaceAll("\uFE0F", ""));
      if (!icon && !project.faviconPath && !project.archivedAt) paths.push(physicalProjectKey);
    }
    if (paths.length) checkouts.set(group.key, paths.sort());
  }
  return { checkouts, reserved };
}

export function assignProjectAnimals(
  { checkouts, reserved }: ReturnType<typeof projectAnimalCandidates>,
  saved: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const available = new Set(
    PROJECT_ANIMALS.filter((animal) => !reserved.has(animal.replaceAll("\uFE0F", ""))),
  );
  const next = new Map<string, string>();
  const retained = new Set<string>();
  const pending: string[] = [];
  // 单目录优先恢复其原图标。多个工作副本合并时，优先沿用已显示的组图标。
  // 先处理有目录记录的项目，避免新克隆的旧仓库抢走原目录的动物。
  const hasHistory = (key: string) => checkouts.get(key)?.some((path) => saved[path]);
  const keys = [...checkouts.keys()].sort();
  keys.sort((a, b) => Number(hasHistory(b)) - Number(hasHistory(a)));
  for (const key of keys) {
    const paths = checkouts.get(key)!;
    const candidates = paths.length === 1 ? [...paths, key] : [key, ...paths];
    const animal = candidates.map((id) => saved[id]).find((value) => value && available.has(value));
    if (animal) {
      available.delete(animal);
      retained.add(animal);
      next.set(key, animal);
    } else pending.push(key);
  }

  // 给暂时离线、已归档或换了图标的项目留座，动物用完后再收回。
  const previous = new Set(Object.values(saved));
  const choices = [...available].sort((a, b) => Number(previous.has(a)) - Number(previous.has(b)));
  pending.forEach((key, index) => {
    const animal = choices[index];
    if (animal) {
      next.set(key, animal);
      available.delete(animal);
    }
  });
  for (const [key, animal] of Object.entries(saved)) {
    if (!checkouts.has(key) && (available.has(animal) || retained.has(animal)))
      next.set(key, animal);
  }
  // 组和目录可共用一只动物。合并前各目录有自己的图标时，留给以后拆分使用。
  for (const [key, paths] of checkouts) {
    const animal = next.get(key);
    if (!animal) continue;
    for (const path of paths) {
      if (paths.length === 1 || !next.has(path)) next.set(path, animal);
    }
  }
  if (
    next.size === Object.keys(saved).length &&
    [...next].every(([key, value]) => saved[key] === value)
  ) {
    return saved;
  }
  return Object.fromEntries(next);
}
