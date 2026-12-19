"use client";

import * as React from "react";
import Link from "next/link";
import {
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { mainNavItems, toolsNavItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  SidebarGroupLabel,
  SidebarNavItem,
} from "@/components/layout/sidebar-nav-item";
import { FamoraMark } from "@/components/layout/famora-mark";
import type { ShellUser } from "@/components/layout/user-menu";
import { useT } from "@/lib/i18n/client";

type AppSidebarProps = {
  user: ShellUser;
  familyName: string;
  isAdmin: boolean;
  enabledFeatures: string[];
  badges?: Record<string, number>;
};

const STORAGE_KEY = "famora.sidebar.collapsed";

function subscribeCollapsed(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("famora.sidebar:change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("famora.sidebar:change", callback);
  };
}

function getCollapsedSnapshot() {
  return window.localStorage.getItem(STORAGE_KEY) === "1";
}

export function AppSidebar({
  user,
  familyName,
  isAdmin,
  enabledFeatures,
  badges = {},
}: AppSidebarProps) {
  const t = useT();
  const collapsed = React.useSyncExternalStore(
    subscribeCollapsed,
    getCollapsedSnapshot,
    () => false,
  );

  const setCollapsed = React.useCallback((value: boolean) => {
    window.localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
    window.dispatchEvent(new CustomEvent("famora.sidebar:change"));
  }, []);

  const visibleMain = mainNavItems.filter(
    (item) => !item.featureKey || enabledFeatures.includes(item.featureKey),
  );
  const visibleTools = toolsNavItems.filter(
    (item) => !item.featureKey || enabledFeatures.includes(item.featureKey),
  );

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex",
        collapsed ? "w-[68px]" : "w-[260px]",
      )}
    >
      {/* Identity */}
      <div
        className={cn(
          "flex h-[var(--topbar-height)] items-center gap-2 px-4",
          collapsed && "justify-center px-0",
        )}
      >
        <Link
          href="/"
          aria-label={collapsed ? `${familyName} home` : undefined}
          className="flex min-w-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FamoraMark />
          {!collapsed ? (
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium leading-tight">
                {familyName}
              </span>
              <span className="block text-xs leading-tight text-muted-foreground">
                {t("Famora")}</span>
            </span>
          ) : null}
        </Link>
      </div>

      {/* Search entry */}
      <div className={cn("px-3 pb-2", collapsed && "flex justify-center px-0")}>
        <button
          type="button"
          aria-label={collapsed ? t("Search") : undefined}
          title={collapsed ? t("Search (Ctrl K)") : undefined}
          className={cn(
            "flex h-9 items-center gap-2.5 rounded-md border border-input bg-card px-2.5 text-sm text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            collapsed ? "w-9 justify-center px-0" : "w-full",
          )}
          onClick={() =>
            document.dispatchEvent(new CustomEvent("famora:open-search"))
          }
        >
          <Search className="h-4 w-4 shrink-0" aria-hidden />
          {!collapsed ? (
            <>
              <span className="flex-1 text-left">{t("Search")}</span>
              <kbd className="pointer-events-none rounded border border-border bg-muted px-1 font-mono text-[11px] leading-4 text-muted-foreground">
                {t("Ctrl K")}</kbd>
            </>
          ) : null}
        </button>
      </div>

      {/* Navigation */}
      <nav
        className={cn(
          "flex-1 overflow-y-auto px-3 pb-4 pt-2",
          collapsed && "px-2.5",
        )}
        aria-label={t("Main navigation")}
      >
        <div className="space-y-0.5">
          {visibleMain.map((item) => (
            <SidebarNavItem
              key={item.href}
              item={item}
              badgeCount={item.badgeKey ? (badges[item.badgeKey] ?? 0) : 0}
              collapsed={collapsed}
            />
          ))}
        </div>
        {visibleTools.length ? (
          <>
            {collapsed ? (
              <div className="mx-2 my-4 h-px bg-sidebar-border" />
            ) : (
              <SidebarGroupLabel>{t("Tools")}</SidebarGroupLabel>
            )}
            <div className="space-y-0.5">
              {visibleTools.map((item) => (
                <SidebarNavItem
                  key={item.href}
                  item={item}
                  collapsed={collapsed}
                />
              ))}
            </div>
          </>
        ) : null}
        {isAdmin ? (
          <>
            {collapsed ? (
              <div className="mx-2 my-4 h-px bg-sidebar-border" />
            ) : (
              <SidebarGroupLabel>{t("Administration")}</SidebarGroupLabel>
            )}
            <SidebarNavItem
              item={{ title: "Admin Panel", href: "/admin", icon: ShieldCheck }}
              collapsed={collapsed}
            />
          </>
        ) : null}
      </nav>

      {/* Quick action + collapse */}
      <div
        className={cn(
          "flex items-center gap-2 border-t border-sidebar-border p-3",
          collapsed && "flex-col px-0",
        )}
        aria-label={t("Signed in as {name}", { name: user.name })}
      >
        <Button
          size={collapsed ? "icon" : "default"}
          className={cn("flex-1", collapsed && "flex-none")}
          aria-label={collapsed ? t("Create") : undefined}
          onClick={() =>
            document.dispatchEvent(new CustomEvent("famora:open-create"))
          }
        >
          <Plus aria-hidden />
          {!collapsed ? t("Create") : null}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          title={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden />
          ) : (
            <PanelLeftClose aria-hidden />
          )}
        </Button>
      </div>
    </aside>
  );
}
