"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { adminNavItems } from "@/lib/navigation";
import { useT } from "@/lib/i18n/client";

export function AdminNav() {
  const t = useT();
  const pathname = usePathname();

  return (
    <nav
      className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:gap-0.5 md:px-0"
      aria-label={t("Admin")}
    >
      {adminNavItems.map((item) => {
        const actualHref = item.href;
        const active =
          actualHref === "/admin"
            ? pathname === "/admin"
            : pathname.startsWith(actualHref);
        return (
          <Link
            key={actualHref}
            href={actualHref}
            className={cn(
              "flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "index-tab bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className="truncate">{t(item.title)}</span>
          </Link>
        );
      })}
    </nav>
  );
}