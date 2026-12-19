"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n/client";

const settingsSections = [
  { href: "/settings", label: "Overview" },
  { href: "/settings/profile", label: "My Profile" },
  { href: "/settings/appearance", label: "Appearance" },
  { href: "/settings/notifications", label: "Notifications" },
  { href: "/settings/privacy", label: "Privacy" },
  { href: "/settings/chat", label: "Chat & Messaging" },
  { href: "/settings/agenda", label: "Agenda & Calendar" },
  { href: "/settings/personal-notebook", label: "Personal Notebook" },
  { href: "/settings/family-notebook", label: "Family Notebook" },
  { href: "/settings/files", label: "Files & Uploads" },
  { href: "/settings/playroom", label: "Playroom" },
  { href: "/settings/accessibility", label: "Accessibility" },
  { href: "/settings/language", label: "Language & Region" },
  { href: "/settings/family-preferences", label: "Family Preferences" },
  { href: "/settings/role", label: "My Role & Permissions" },
  { href: "/settings/connected-accounts", label: "Connected Accounts" },
  { href: "/settings/sessions", label: "Sessions & Devices" },
] as const;

export function SettingsNav({ className }: { className?: string }) {
  const t = useT();
  const pathname = usePathname();

  return (
    <nav className={cn(
        "-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:gap-0.5 md:px-0",
        className,
      )} aria-label={t("Settings")}>
      {settingsSections.map((section) => {
        const active =
          section.href === "/settings"
            ? pathname === "/settings"
            : pathname.startsWith(section.href);
        return (
          <Link
            key={section.href}
            href={section.href}
            className={cn(
              "flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "index-tab bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            {t(section.label)}
          </Link>
        );
      })}
    </nav>
  );
}