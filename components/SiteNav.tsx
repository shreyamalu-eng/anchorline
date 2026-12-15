"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/karthik", "Investment head"], ["/family", "Family"], ["/owner", "Owner"]] as const;

export function SiteNav() {
  const path = usePathname();
  return (
    <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-1 px-4 py-3 sm:px-6">
      <Link href="/" className="flex min-h-11 items-center text-lg font-semibold tracking-tight">Anchorline Capital</Link>
      <nav aria-label="Views" className="-mx-3 flex">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
            className={`flex min-h-11 items-center px-3 text-sm ${path === href ? "font-semibold text-white underline decoration-2 underline-offset-8" : "text-white/80 hover:text-white"}`}>{label}</Link>
        ))}
      </nav>
    </div>
  );
}
