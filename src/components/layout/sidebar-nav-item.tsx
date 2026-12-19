"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import type { NavItem } from "@/types/navigation";
import { useT } from "@/lib/i18n/client";

type SidebarNavItemProps = {
  item: NavItem;
  badgeCount?: number;
  collapsed?: boolean;
  onNavigate?: () => void;
  /** Larger touch rows for sheets on touch devices. */
  touch?: boolean;
};

export function SidebarNavItem({
  item,
  badgeCount = 0,
  collapsed = false,
  onNavigate,
  touch = false,
}: SidebarNavItemProps) {
  const t = useT();
  const pathname = usePathname();
  const Icon = item.icon;
  const active =
    item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-label={collapsed ? t(item.title) : undefined}
      title={collapsed ? t(item.title) : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        touch ? "min-h-11" : "h-9",
        active
          ? "index-tab bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-sidebar-foreground",
        collapsed && "justify-center px-0",
      )}
    >
      <span className="flex w-5 shrink-0 justify-center">
        <Icon className="h-4 w-4" strokeWidth={active ? 2 : 1.75} aria-hidden />
      </span>
      {!collapsed ? (
        <>
          <span className="truncate">{t(item.title)}</span>
          {badgeCount > 0 ? (
            <span className="ml-auto min-w-5 rounded-md bg-secondary px-1.5 text-center text-[11px] font-medium leading-5 tabular-nums text-secondary-foreground">
              {badgeCount > 99 ? "99+" : badgeCount}
              <span className="sr-only"> {t("unread")}</span>
            </span>
          ) : null}
        </>
      ) : badgeCount > 0 ? (
        <span
          aria-hidden
          className="absolute right-2 top-1.5 size-1.5 rounded-full bg-primary"
        />
      ) : null}
    </Link>
  );
}

/** Quiet sentence-case label above a group of navigation rows. */
export function SidebarGroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2.5 pb-2 pt-6 text-xs font-medium text-muted-foreground">
      {children}
    </div>
  );
}
