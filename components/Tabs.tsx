"use client";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface TabItem { id: string; label: string; count?: number; panel: ReactNode }

/** Tabs with a linkable address (#emails) and the usual arrow-key behaviour. */
export function Tabs({ items, label }: { items: TabItem[]; label: string }) {
  const [active, setActive] = useState(items[0]!.id);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    const read = () => { const id = location.hash.slice(1); if (items.some((i) => i.id === id)) setActive(id); };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, [items]);
  const choose = (id: string) => { setActive(id); history.replaceState(null, "", `#${id}`); };
  const onKey = (e: KeyboardEvent) => {
    const i = items.findIndex((t) => t.id === active);
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = items[(to + items.length) % items.length]!;
    choose(next.id);
    buttons.current.get(next.id)?.focus();
  };
  return (
    <div className="card rise min-w-0">
      <div role="tablist" aria-label={label} onKeyDown={onKey} className="flex gap-x-1 overflow-x-auto border-b border-line px-3 pt-1 sm:px-4">
        {items.map((t) => (
          <button key={t.id} ref={(el) => { if (el) buttons.current.set(t.id, el); }} role="tab" id={`tab-${t.id}`} aria-selected={active === t.id} aria-controls={`panel-${t.id}`} tabIndex={active === t.id ? 0 : -1} onClick={() => choose(t.id)}
            className={`relative min-h-12 shrink-0 whitespace-nowrap px-3 text-sm font-medium -outline-offset-2 transition-colors ${active === t.id ? "text-ink" : "text-muted hover:text-ink"}`}>
            {t.label}{t.count !== undefined && <span className={`ml-1.5 rounded-full px-1.5 py-px text-[11px] font-semibold ${active === t.id ? "bg-signal text-ink" : "bg-ground text-muted"}`}>{t.count}</span>}
            <span aria-hidden className={`absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-ink transition-transform duration-200 ${active === t.id ? "scale-x-100" : "scale-x-0"}`} />
          </button>
        ))}
      </div>
      {items.map((t) => <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={active !== t.id} className="p-4 sm:p-6">{t.panel}</div>)}
    </div>
  );
}
