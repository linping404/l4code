import { PROJECT_ICON_COLORS } from "./projectIconColors";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { projectMonogram } from "@t3tools/shared/projectMonogram";

export interface ProjectIdentity {
  readonly monogram: string;
  readonly color: ProjectIconColor;
}

function normalizeProjectName(projectName: string): string {
  return projectName.normalize("NFKC").trim();
}

function projectColor(projectName: string): ProjectIconColor {
  const seed = normalizeProjectName(projectName).toLocaleLowerCase("en-US") || "project";
  let index = 0;
  for (const glyph of seed) {
    index = (index * 31 + (glyph.codePointAt(0) ?? 0)) % PROJECT_ICON_COLORS.length;
  }
  return PROJECT_ICON_COLORS[index]?.value ?? "blue";
}

// 只在生成默认缩写时忽略年月或日期，项目名和配色仍以完整名称为准。
const DATE_PREFIX =
  /^(?:19|20)?\d{2}([._-]?)(?:0[1-9]|1[0-2])(?:\1(?:0[1-9]|[12]\d|3[01]))?(?=[._\s-])/u;

function automaticMonogram(projectName: string): string {
  const title = projectName.trim();
  const prefix = DATE_PREFIX.exec(title)?.[0];
  // 不把四位数的项目编号当成紧凑年月。
  if (!prefix || prefix.length === 4) return projectMonogram(projectName);
  const name = title.slice(prefix.length).replace(/^[._\s-]+/u, "");
  if (!/\p{L}/u.test(name)) return projectMonogram(projectName);
  if (/^[A-Z]+$/.test(name)) return name.slice(0, 2);

  // 拆开 MailServer 和 PDFStore，数字、中文及多语言字形仍交给原生逻辑。
  return projectMonogram(name.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/gu, " "));
}

export function deriveProjectIdentity(projectName: string): ProjectIdentity {
  return {
    monogram: automaticMonogram(projectName),
    color: projectColor(projectName),
  };
}
