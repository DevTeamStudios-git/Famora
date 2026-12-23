"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";

import { useOnline } from "@/components/shared/parts";
import { Input } from "@/components/ui/input";
import { SHARED_CATEGORIES, SHARED_CATEGORY_LABELS } from "@/lib/shared/config";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

const TYPES = [
  [null, "All"],
  ["DOCUMENT", "Documents"],
  ["CODE", "Code"],
  ["LINK", "Links"],
] as const;

export const selectClass =
  "h-9 rounded-md border border-input bg-card px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SharedFilters() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const type = params.get("type");
  // Changing the list offline would swap the app for the browser's error page.
  const online = useOnline();

  const update = (name: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(name, value);
    else next.delete(name);
    next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  useEffect(() => {
    if (!online) return;
    const timer = setTimeout(() => {
      if ((params.get("q") ?? "") !== search.trim()) update("q", search.trim() || null);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the typed value, or being back online
  }, [search, online]);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center">
      <div className="relative w-full lg:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={search}
          maxLength={100}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("Search titles, descriptions and tags")}
          aria-label={t("Search titles, descriptions and tags")}
          className="pl-9"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("Filter by type")}>
        {TYPES.map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={type === value}
            disabled={!online}
            onClick={() => update("type", value)}
            className={cn(
              "inline-flex h-8 items-center rounded-full border px-3 text-[13px] transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              type === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted",
            )}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="flex gap-2 lg:ml-auto">
        <select
          aria-label={t("Category")}
          disabled={!online}
          value={params.get("category") ?? ""}
          onChange={(event) => update("category", event.target.value || null)}
          className={cn(selectClass, "min-w-0 flex-1")}
        >
          <option value="">{t("All categories")}</option>
          {SHARED_CATEGORIES.map((key) => (
            <option key={key} value={key}>
              {t(SHARED_CATEGORY_LABELS[key])}
            </option>
          ))}
        </select>
        <select
          aria-label={t("Sort by")}
          disabled={!online}
          value={params.get("sort") ?? "newest"}
          onChange={(event) => update("sort", event.target.value === "newest" ? null : event.target.value)}
          className={cn(selectClass, "min-w-0 flex-1")}
        >
          <option value="newest">{t("Newest first")}</option>
          <option value="oldest">{t("Oldest first")}</option>
          <option value="title">{t("Title (A to Z)")}</option>
        </select>
      </div>
    </div>
  );
}
