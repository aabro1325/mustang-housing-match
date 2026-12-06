import type { ReleaseScope } from "@/core/release";

export type TabId = "home" | "match" | "saved" | "compare" | "preferences" | "help";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "home", label: "Home", icon: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z" },
  { id: "match", label: "Match", icon: "M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" },
  { id: "saved", label: "Saved", icon: "M6 3h12v18l-6-4-6 4z" },
  { id: "compare", label: "Compare", icon: "M4 4h6v16H4zM14 4h6v16h-6z" },
  { id: "preferences", label: "Preferences", icon: "M4 7h16M4 12h16M4 17h10" },
  { id: "help", label: "Help", icon: "M12 17h.01M9.1 9a3 3 0 1 1 4.3 2.7c-.7.4-1.4 1-1.4 1.8V14" },
];

/** Alpha keeps a single Match flow, so the tab bar is not shown. */
export function visibleTabs(scope: ReleaseScope = "full"): { id: TabId; label: string; icon: string }[] {
  return scope === "alpha" ? TABS.filter((t) => t.id === "match") : TABS;
}

export function TabBar({ active, onChange }: { active: TabId; onChange: (t: TabId) => void }) {
  return (
    <nav class="app__tabbar" role="tablist" aria-label="Sections" style="overflow-x:auto">
      {TABS.map((t) => (
        <button key={t.id} role="tab" class="tab" aria-selected={active === t.id} onClick={() => onChange(t.id)}>
          <svg class="tab__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d={t.icon} />
          </svg>
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
