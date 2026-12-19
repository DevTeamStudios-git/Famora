"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { Bell, Menu, Search, Sun, Moon, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { FamoraMark } from "@/components/layout/famora-mark";
import { UserMenu, type ShellUser } from "@/components/layout/user-menu";
import { mainNavItems, toolsNavItems, systemNavItems } from "@/lib/navigation";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useT } from "@/lib/i18n/client";
const subscribeHydration = () => () => {};
const clientReady = () => true;
const serverReady = () => false;
export function Topbar({
  user,
  familyName,
  isAdmin,
  enabledFeatures,
}: {
  user: ShellUser;
  familyName: string;
  isAdmin: boolean;
  enabledFeatures: string[];
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientReady,
    serverReady,
  );
  const enabled = <T extends { featureKey?: string }>(item: T) =>
    !item.featureKey || enabledFeatures.includes(item.featureKey);
  const main = mainNavItems.filter(enabled);
  const tools = toolsNavItems.filter(enabled);
  const system = systemNavItems.filter(enabled);
  const items = [...main, ...tools, ...system];
  const title =
    items
      .filter((item) =>
        item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
      )
      .sort((a, b) => b.href.length - a.href.length)[0]?.title ??
    t("Family workspace");
  const titleLabel = t(title);
  const close = () => setOpen(false);
  return (
    <header className="app-topbar sticky top-0 z-30 flex items-center gap-2 px-3 sm:gap-3 sm:px-5 lg:px-8">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="-ml-1 lg:hidden"
            aria-label={t("Open navigation")}
          >
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-80 overflow-y-auto p-4">
          <SheetHeader className="flex-row items-center gap-2.5 space-y-0">
            <FamoraMark />
            <SheetTitle className="truncate text-base">{familyName}</SheetTitle>
          </SheetHeader>
          <nav className="mt-6" aria-label={t("Mobile navigation")}>
            <div className="space-y-0.5">
              {main.map((item) => (
                <SidebarNavItem key={item.href} item={item} onNavigate={close} touch />
              ))}
            </div>
            {tools.length ? <SidebarGroupLabel>{t("Tools")}</SidebarGroupLabel> : null}
            <div className="space-y-0.5">
              {[...tools, ...system].map((item) => (
                <SidebarNavItem key={item.href} item={item} onNavigate={close} touch />
              ))}
            </div>
            {isAdmin && (
              <>
                <SidebarGroupLabel>{t("Administration")}</SidebarGroupLabel>
                <SidebarNavItem
                  item={{ title: t("Admin Panel"), href: "/admin", icon: ShieldCheck }}
                  onNavigate={close}
                  touch
                />
              </>
            )}
          </nav>
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 items-center gap-2.5 lg:hidden">
        <div className="min-w-0">
          <span className="block truncate text-[15px] font-medium leading-tight">
            {titleLabel}
          </span>
          <p className="truncate text-xs leading-tight text-muted-foreground">
            {familyName}
          </p>
        </div>
      </div>
      <div className="hidden min-w-44 truncate text-[15px] font-medium lg:block">
        {titleLabel}
      </div>
      <Link
        href="/search"
        className="mx-auto hidden h-9 w-full max-w-md min-w-0 items-center gap-2.5 rounded-lg border border-input bg-card px-3 text-sm text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="truncate">{t("Search your family workspace")}</span>
        <kbd className="ml-auto hidden shrink-0 rounded border border-border bg-muted px-1 font-mono text-[11px] leading-4 xl:block">
          {t("Ctrl K")}</kbd>
      </Link>
      <div className="ml-auto flex items-center gap-0.5 sm:ml-0 sm:gap-1">
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground sm:hidden"
          asChild
          aria-label={t("Search")}
        >
          <Link href="/search">
            <Search />
          </Link>
        </Button>
        <LanguageSwitcher compact className="hidden md:inline-flex" />
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("Toggle color theme")}
          disabled={!hydrated}
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <Sun className="hidden dark:block" />
          <Moon className="dark:hidden" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          asChild
          aria-label={t("Notifications")}
        >
          <Link href="/notifications">
            <Bell />
          </Link>
        </Button>
        <span aria-hidden className="mx-1.5 h-5 w-px bg-border" />
        <UserMenu user={user} />
      </div>
    </header>
  );
}
