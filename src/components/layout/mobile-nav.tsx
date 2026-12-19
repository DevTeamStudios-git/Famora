"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  CalendarDays,
  ListChecks,
  MessagesSquare,
  MoreHorizontal,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  SidebarGroupLabel,
  SidebarNavItem,
} from "@/components/layout/sidebar-nav-item";
import { mainNavItems, systemNavItems, toolsNavItems } from "@/lib/navigation";
import { useT } from "@/lib/i18n/client";

const bottomItems = [
  { href: "/", label: "Home", icon: Home },
  { href: "/agenda", label: "Agenda", icon: CalendarDays, featureKey: "agenda" },
  { href: "/chat", label: "Chat", icon: MessagesSquare, featureKey: "chat" },
  { href: "/tasks", label: "Tasks", icon: ListChecks, featureKey: "tasks" },
];

type MobileNavProps = {
  enabledFeatures: string[];
  isAdmin?: boolean;
};

const isActive = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

export function MobileNav({ enabledFeatures, isAdmin = false }: MobileNavProps) {
  const t = useT();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const enabled = <T extends { featureKey?: string }>(item: T) =>
    !item.featureKey || enabledFeatures.includes(item.featureKey);

  const visibleBottom = bottomItems.filter(enabled);
  const bottomHrefs = new Set(visibleBottom.map((item) => item.href));
  const visibleMain = mainNavItems
    .filter(enabled)
    .filter((item) => !bottomHrefs.has(item.href));
  const visibleTools = [...toolsNavItems, ...systemNavItems].filter(enabled);
  const moreActive =
    !visibleBottom.some((item) => isActive(pathname, item.href)) &&
    pathname !== "/";
  const close = () => setOpen(false);

  const tabClass = (active: boolean) =>
    cn(
      "relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:bg-muted",
      active ? "text-foreground" : "text-muted-foreground",
    );
  const marker = (active: boolean) =>
    active ? (
      <span
        aria-hidden
        className="absolute inset-x-1/2 top-0 h-0.5 w-6 -translate-x-1/2 rounded-b bg-primary"
      />
    ) : null;

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-border bg-background sm:hidden"
      aria-label={t("Primary")}
      style={{
        height: "calc(56px + env(safe-area-inset-bottom))",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {visibleBottom.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={tabClass(active)}
          >
            {marker(active)}
            <Icon
              className="h-5 w-5"
              strokeWidth={active ? 2 : 1.75}
              aria-hidden
            />
            {t(item.label)}
          </Link>
        );
      })}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button className={tabClass(moreActive)} aria-label={t("Open menu")}>
            {marker(moreActive)}
            <MoreHorizontal className="h-5 w-5" strokeWidth={1.75} aria-hidden />
            {t("More")}</button>
        </SheetTrigger>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] overflow-y-auto px-4 pt-5 sm:hidden"
        >
          <SheetHeader>
            <SheetTitle className="text-base">{t("Everything in Famora")}</SheetTitle>
          </SheetHeader>
          <div className="mt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="space-y-0.5">
              {visibleMain.map((item) => (
                <SidebarNavItem key={item.href} item={item} onNavigate={close} touch />
              ))}
            </div>
            <SidebarGroupLabel>{t("Tools")}</SidebarGroupLabel>
            <div className="space-y-0.5">
              {visibleTools.map((item) => (
                <SidebarNavItem key={item.href} item={item} onNavigate={close} touch />
              ))}
            </div>
            {isAdmin ? (
              <>
                <SidebarGroupLabel>{t("Administration")}</SidebarGroupLabel>
                <SidebarNavItem
                  item={{ title: t("Admin Panel"), href: "/admin", icon: ShieldCheck }}
                  onNavigate={close}
                  touch
                />
              </>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </nav>
  );
}
