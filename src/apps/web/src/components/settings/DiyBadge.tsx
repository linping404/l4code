import { T } from "gt-react";
import type { ReactNode } from "react";

export function DiyBadge({ decorative = true }: { decorative?: boolean }) {
  return (
    <span
      aria-hidden={decorative}
      data-slot="diy-badge"
      className="inline-flex h-4 shrink-0 items-center rounded-sm bg-diy/10 px-1.5 align-middle text-3xs leading-none font-semibold tracking-wide text-diy"
    >
      {"++"}
    </span>
  );
}

export function DiyIntroduction() {
  return (
    <T>
      L4 Code is an unofficial fork of T3 Code. In Settings, <DiyBadge decorative={false} /> marks
      new and improved features.
    </T>
  );
}

export function DiySettingTitle({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      {children}
      <DiyBadge />
    </span>
  );
}
