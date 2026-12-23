import Link from "next/link";
import { CalendarDays, CalendarRange, NotebookPen } from "lucide-react";
import { cn } from "@/lib/utils";
import { getT } from "@/lib/i18n/server";

const TABS = [
  { id: "family", href: "/agenda", title: "Family Agenda", icon: CalendarDays },
  { id: "tempo", href: "/agenda/tempo", title: "Family Tempo", icon: NotebookPen },
  { id: "personal", href: "/agenda/personal", title: "Personal Agenda", icon: CalendarRange },
] as const;

export async function AgendaTabs({ active }: { active: (typeof TABS)[number]["id"] }) {
  const t = await getT();
  return <nav className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-muted p-1" aria-label={t("Agendas")}>
    {TABS.map(({ id, href, title, icon: Icon }) => <Link key={id} href={href} aria-current={active === id ? "page" : undefined} className={cn("flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors", active === id ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:bg-background/60")}><Icon className="size-4" />{t(title)}</Link>)}
  </nav>;
}
