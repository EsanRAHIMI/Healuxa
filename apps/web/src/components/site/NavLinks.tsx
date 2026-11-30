"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/components/ui/cn";

export interface NavItem {
  href: string;
  label: string;
  /** Match only this exact path (e.g. the account home, which prefixes every account page). */
  exact?: boolean;
  /** Other path prefixes that belong to this destination. */
  also?: string[];
}

function isCurrent(pathname: string, item: NavItem): boolean {
  if (item.exact) return pathname === item.href;
  return [item.href, ...(item.also ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Primary navigation row; the current destination is underlined and announced with aria-current. */
export function MainNav({ items, label }: { items: NavItem[]; label: string }) {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={label}>
      <ul className="hx-container flex gap-1 overflow-x-auto py-1.5 text-sm">
        {items.map((item) => {
          const current = isCurrent(pathname, item);
          return (
            <li key={item.href} className="shrink-0">
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 no-underline transition-colors duration-[var(--hx-duration-fast)] hover:no-underline",
                  current ? "bg-primary-soft font-semibold text-on-primary-soft" : "text-text-muted hover:bg-surface-muted hover:text-text",
                )}
              >
                {current ? <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--hx-nav-active-indicator)]" /> : null}
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Thumb-reach navigation for signed-in customers on small screens. */
export function BottomNav({ items, label }: { items: (NavItem & { icon: "home" | "journey" | "search" | "calendar" | "chat" })[]; label: string }) {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={label} className="hx-glass fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] md:hidden" data-testid="bottom-nav">
      <ul className="grid grid-cols-5">
        {items.map((item) => {
          const current = isCurrent(pathname, item);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn("flex min-h-15 flex-col items-center justify-center gap-1 px-1 text-[0.6875rem] leading-tight no-underline", current ? "font-semibold text-text" : "text-text-muted")}
              >
                <span
                  className={cn(
                    "flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-[var(--hx-duration-fast)]",
                    current && "bg-[var(--hx-nav-active-bg)] text-[var(--hx-nav-active-fg)]",
                  )}
                >
                  <Icon name={item.icon} />
                </span>
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

const PATHS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z",
  journey: "M5 19V6m0 0 4-2 6 3 4-2v10l-4 2-6-3-4 2",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Zm5-2 5 5",
  calendar: "M4 6h16v14H4V6Zm0 4h16M8 3v4m8-4v4",
  chat: "M4 5h16v11H9l-5 4V5Z",
};

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
