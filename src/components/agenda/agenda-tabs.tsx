import Link from "next/link";
import { CalendarDays, CalendarRange } from "lucide-react";
import { cn } from "@/lib/utils";

export function AgendaTabs({ active }: { active: "family" | "personal" }) {
  return <nav className="mb-4 flex w-fit max-w-full gap-1 rounded-full bg-muted p-1" aria-label="Agendas">
    {[{ id: "family", href: "/agenda", title: "Family Agenda", icon: CalendarDays }, { id: "personal", href: "/agenda/personal", title: "Personal Agenda", icon: CalendarRange }].map(({ id, href, title, icon: Icon }) => <Link key={id} href={href} aria-current={active === id ? "page" : undefined} className={cn("flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors", active === id ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:bg-background/60")}><Icon className="size-4" />{title}</Link>)}
  </nav>;
}
