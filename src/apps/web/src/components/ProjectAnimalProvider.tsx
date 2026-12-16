import {
  buildProjectGroups,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import * as Schema from "effect/Schema";
import { useEffect, type ReactNode } from "react";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useClientSettings } from "../hooks/useSettings";
import {
  assignProjectAnimals,
  ProjectAnimalContext,
  projectAnimalCandidates,
} from "../projectAnimals";
import { useProjects } from "../state/entities";

const Bindings = Schema.Record(Schema.String, Schema.String);
const EMPTY: typeof Bindings.Type = {};

export function ProjectAnimalProvider({ children }: { children: ReactNode }) {
  const projects = useProjects();
  const settings = useClientSettings(selectProjectGroupingSettings);
  // 旧窗口会清除同一动物的重复记录，保留旧表只作首次读取。
  const [legacy] = useLocalStorage("t3code:diy:project-animals:v1", EMPTY, Bindings);
  const [saved, save] = useLocalStorage("t3code:diy:project-animals:v2", legacy, Bindings);
  const groups = buildProjectGroups({ projects, settings, groupScratchProjects: true });
  const candidates = projectAnimalCandidates(groups);
  const assigned = assignProjectAnimals(candidates, saved);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- 持久化新分配的动物，写入前合并其他窗口保存的绑定。
  useEffect(() => {
    if (assigned !== saved) save((current) => assignProjectAnimals(candidates, current));
  }, [assigned, saved, candidates, save]);

  const byCheckout = new Map<string, string>();
  for (const group of groups) {
    const animal = assigned[group.key];
    if (!animal || group.representative.isScratch) continue;
    for (const { physicalProjectKey } of group.members) byCheckout.set(physicalProjectKey, animal);
  }
  return <ProjectAnimalContext value={byCheckout}>{children}</ProjectAnimalContext>;
}
