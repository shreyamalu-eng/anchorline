"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const icon = (d: ReactNode) => <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0">{d}</svg>;

const LINKS = [
  { href: "/", label: "Overview", icon: icon(<><path d="M3 9.5 10 4l7 5.5" /><path d="M5 8.5V16h10V8.5" /></>) },
  { href: "/karthik", label: "Investment head", icon: icon(<><path d="M3 16h14" /><path d="M5 13V9" /><path d="M9 13V5" /><path d="M13 13v-3" /><path d="M17 13V7" /></>) },
  { href: "/family", label: "Family", icon: icon(<><circle cx="7" cy="7" r="2.5" /><circle cx="14" cy="8" r="2" /><path d="M2.5 16c.6-2.6 2.4-4 4.5-4s3.9 1.4 4.5 4" /><path d="M12.5 12.3c1.9-.2 3.6.9 4.2 3.2" /></>) },
  { href: "/owner", label: "Owner", icon: icon(<><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.5 2.5" /></>) },
] as const;

export function Brand() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-md">
      <svg aria-hidden viewBox="0 0 32 32" className="h-7 w-7"><rect width="32" height="32" rx="8" fill="#0f1115" /><rect x="5" y="13" width="13" height="6" rx="3" fill="#ffd23f" /><rect x="21" y="7" width="3" height="18" fill="#fff" /></svg>
      <span className="text-[15px] font-semibold tracking-tight">Anchorline</span>
    </Link>
  );
}

/** Left rail on a wide screen, a scrolling strip under the brand on a phone. */
export function SiteNav() {
  const path = usePathname();
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 lg:flex">
        <div className="px-2"><Brand /></div>
        <nav aria-label="Views" className="mt-6">
          <p className="eyebrow px-3 pb-2">Pilot</p>
          <ul className="space-y-0.5">
            {LINKS.map((l) => {
              const on = path === l.href;
              return (
                <li key={l.href}>
                  <Link href={l.href} aria-current={on ? "page" : undefined}
                    className={`group relative flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${on ? "bg-ground font-semibold text-ink" : "text-muted hover:bg-raised hover:text-ink"}`}>
                    <span aria-hidden className={`absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-signal transition-transform duration-200 ${on ? "scale-y-100" : "scale-y-0"}`} />
                    {l.icon}{l.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-auto rounded-xl border border-line bg-raised p-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold">Paper account</p>
            <span className="chip bg-signal text-ink">Paper</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">Real prices, pretend money. Nothing here is investment advice.</p>
        </div>
      </aside>
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between px-4 pt-2"><Brand /><span className="chip bg-signal text-ink">Paper</span></div>
        <nav aria-label="Views" className="-mb-px flex gap-1 overflow-x-auto px-2">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}
              className={`flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm ${path === l.href ? "border-signal font-semibold text-ink" : "border-transparent text-muted"}`}>{l.label}</Link>
          ))}
        </nav>
      </header>
    </>
  );
}
