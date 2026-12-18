"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createQuizCategory, deleteQuizCategory } from "@/server/actions/games";

type Category = { key: string; label: string; customId?: string; canDelete?: boolean };

export function LibraryFilters({ categories, canCreate }: { categories: Category[]; canCreate: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const active = params.get("category");

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // Debounced search keeps typing smooth and the URL shareable.
  useEffect(() => {
    const handle = setTimeout(() => {
      if ((params.get("q") ?? "") !== search.trim()) update({ q: search.trim() || null });
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the typed value
  }, [search]);

  const addCategory = () =>
    start(async () => {
      const result = await createQuizCategory(name);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Added "${result.data.name}".`);
      setName("");
      setAdding(false);
      router.refresh();
    });

  const removeCategory = (category: Category) =>
    start(async () => {
      const result = await deleteQuizCategory(category.customId!);
      if (!result.ok) return void toast.error(result.error);
      if (active === category.key) update({ category: null });
      router.refresh();
    });

  const chip = "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] transition-colors";

  return (
    <div className="space-y-3">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search quizzes"
          aria-label="Search quizzes"
          className="h-10 pl-9"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
        <button
          type="button"
          aria-pressed={!active}
          onClick={() => update({ category: null })}
          className={cn(chip, !active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}
        >
          All
        </button>
        {categories.map((category) => (
          <span key={category.key} className="inline-flex items-center">
            <button
              type="button"
              aria-pressed={active === category.key}
              onClick={() => update({ category: active === category.key ? null : category.key })}
              className={cn(
                chip,
                active === category.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted",
                category.canDelete && "rounded-r-none pr-2",
              )}
            >
              {category.label}
            </button>
            {category.canDelete ? (
              <button
                type="button"
                onClick={() => removeCategory(category)}
                disabled={pending}
                aria-label={`Remove category ${category.label}`}
                className="inline-flex h-8 items-center rounded-r-full border border-l-0 border-border bg-card px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </span>
        ))}
        {canCreate ? (
          adding ? (
            <form
              className="inline-flex items-center gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                addCategory();
              }}
            >
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                placeholder="Category name"
                aria-label="New category name"
                className="h-8 w-40"
              />
              <Button type="submit" size="sm" loading={pending} disabled={!name.trim()}>
                Add
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className={cn(chip, "border-dashed border-border text-muted-foreground hover:text-foreground")}>
              <Plus className="size-3.5" aria-hidden /> New category
            </button>
          )
        ) : null}
      </div>
    </div>
  );
}
