import Link from "next/link";
import { prisma } from "@/lib/prisma/client";
import { requireAccess } from "@/server/workspace-access";
import { modules } from "@/lib/workspace";
import { hasPermission } from "@/lib/authorization/authorization";
import { Refresh } from "@/components/core/refresh";
import { preferencesForUser } from "@/server/queries/preferences";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/core/empty-state";
import { SectionHeader, StatusLabel } from "@/components/core/page-header";
import {
  BookOpen,
  CalendarDays,
  ChefHat,
  ContactRound,
  Folder,
  Images,
  LayoutGrid,
  MapPin,
  ListChecks,
  Megaphone,
  MessagesSquare,
  Vote,
  Gamepad2,
  FolderSymlink,
} from "lucide-react";
import { getT } from "@/lib/i18n/server";
const shortcutIcons: Record<string, typeof BookOpen> = {
  "/chat": MessagesSquare,
  "/agenda": CalendarDays,
  "/tasks": ListChecks,
  "/notebook": BookOpen,
  "/notebook/personal": BookOpen,
  "/contacts": ContactRound,
  "/recipes": ChefHat,
  "/announcements": Megaphone,
  "/files": Folder,
  "/memories": Images,
  "/tools/polls": Vote,
  "/games": Gamepad2,
  "/shared": FolderSymlink,
};
export async function generateMetadata() {
  const t = await getT();
  return { title: t("Home") };
}
const addDays = (date: Date, days: number) =>
  new Date(date.getTime() + days * 86_400_000);
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string }>;
}) {
  const t = await getT();
  const access = await requireAccess();
  if ((await searchParams).start === "1") {
    const preferences = await preferencesForUser(access.user.id);
    const landing = preferences["family-preferences"]?.landingPage;
    if (landing === "agenda" || landing === "chat" || landing === "tasks")
      redirect(`/${landing}`);
  }
  const familyId = access.familyId;
  const disabled = await prisma.familyFeature.findMany({
    where: { familyId, enabled: false },
    select: { key: true },
  });
  const enabled = (key: string) => !disabled.some((f) => f.key === key);
  const [tasks, events, announcements] = await Promise.all([
    hasPermission(access.membership, "tasks.read") && enabled("tasks")
      ? prisma.task.findMany({
          where: { familyId, deletedAt: null, status: { not: "COMPLETED" } },
          select: { id: true, title: true, dueAt: true, priority: true },
          orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
          take: 5,
        })
      : [],
    hasPermission(access.membership, "agenda.read") && enabled("agenda")
      ? prisma.calendarEvent.findMany({
          where: {
            familyId,
            deletedAt: null,
            endAt: { gte: new Date() },
            OR: [
              { visibility: "FAMILY" },
              { createdByMemberId: access.memberId },
              { attendees: { some: { memberId: access.memberId } } },
            ],
          },
          select: {
            id: true,
            title: true,
            startAt: true,
            allDay: true,
            location: true,
          },
          orderBy: { startAt: "asc" },
          take: 5,
        })
      : [],
    hasPermission(access.membership, "announcements.read") &&
    enabled("announcements")
      ? prisma.announcement.findMany({
          where: {
            familyId,
            deletedAt: null,
            AND: [
              {
                OR: [
                  { status: "PUBLISHED" },
                  { status: "SCHEDULED", scheduledFor: { lte: new Date() } },
                ],
              },
              { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            ],
          },
          select: { id: true, title: true, priority: true },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
  ]);
  const TZ = "America/Toronto";
  const fmt = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, ...options });
  const dayKey = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
  const now = new Date();
  const todayKey = dayKey.format(now);
  const tomorrowKey = dayKey.format(addDays(now, 1));
  const relativeDay = (date: Date) => {
    const key = dayKey.format(date);
    if (key === todayKey) return t("Today");
    if (key === tomorrowKey) return t("Tomorrow");
    return fmt({ weekday: "short", month: "short", day: "numeric" }).format(date);
  };
  const timeOf = (date: Date) =>
    fmt({ hour: "numeric", minute: "2-digit" }).format(date);
  const eventWhen = (e: (typeof events)[number]) =>
    e.allDay
      ? t("{day} · All day", { day: relativeDay(e.startAt) })
      : `${relativeDay(e.startAt)} · ${timeOf(e.startAt)}`;
  const [next, ...later] = events;
  const shortcuts = [
    {
      title: t("Family Chat"),
      path: "/chat",
      feature: "chat",
      read: "chat.read" as const,
    },
    {
      title: t("Agenda"),
      path: "/agenda",
      feature: "agenda",
      read: "agenda.read" as const,
    },
    ...Object.values(modules).map((m) => ({ ...m, title: t(m.title) })),
    {
      title: t("Shared (section)"),
      path: "/shared",
      feature: "shared",
      read: "shared.read" as const,
    },
    {
      title: t("Playroom"),
      path: "/games",
      feature: "games",
      read: "games.read" as const,
    },
  ].filter(
    (m) => enabled(m.feature) && hasPermission(access.membership, m.read),
  );
  const priorityTone = (p: string) =>
    p === "URGENT" ? "danger" : p === "HIGH" || p === "IMPORTANT" ? "warning" : null;
  return (
    <div className="space-y-8 lg:space-y-10">
      <Refresh />
      <header className="flex flex-col gap-1 border-b border-border pb-6 sm:pb-8">
        <p className="text-[13px] text-muted-foreground">
          <time dateTime={now.toISOString()}>
            {fmt({ dateStyle: "full" }).format(now)}
          </time>
        </p>
        <h1 className="text-[28px] font-medium leading-tight sm:text-[32px]">
          {t("A little more together.")}</h1>
        <p className="max-w-xl text-sm text-muted-foreground">
          {t("Plans, conversations and family records, kept in one place.")}</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-10">
        {/* Primary column: what's coming up */}
        <section aria-labelledby="coming-up" className="min-w-0 space-y-4">
          <SectionHeader
            id="coming-up"
            title={t("Coming up")}
            action={
              enabled("agenda") ? (
                <Link href="/agenda" className="hover:text-foreground">
                  {t("Open agenda")}</Link>
              ) : null
            }
          />
          {next ? (
            <div className="overflow-hidden rounded-2xl border border-border bg-card">
              <Link
                href="/agenda"
                className="group flex gap-5 p-5 transition-colors hover:bg-muted/50 sm:p-6"
              >
                <div className="flex w-14 shrink-0 flex-col items-center border-r border-border pr-5 text-center">
                  <span className="text-xs font-medium text-primary">
                    {fmt({ month: "short" }).format(next.startAt)}
                  </span>
                  <span className="text-[28px] font-medium leading-none tabular-nums">
                    {fmt({ day: "numeric" }).format(next.startAt)}
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    {fmt({ weekday: "short" }).format(next.startAt)}
                  </span>
                </div>
                <div className="min-w-0 self-center">
                  <p className="text-[13px] tabular-nums text-muted-foreground">
                    {eventWhen(next)}
                  </p>
                  <p className="mt-0.5 truncate text-lg font-medium">
                    {next.title}
                  </p>
                  {next.location ? (
                    <p className="mt-1 flex items-center gap-1.5 truncate text-sm text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      {next.location}
                    </p>
                  ) : null}
                </div>
              </Link>
              {later.length ? (
                <ul className="divide-y divide-border border-t border-border">
                  {later.map((e) => (
                    <li key={e.id}>
                      <Link
                        href="/agenda"
                        className="flex items-baseline gap-4 px-5 py-3 text-sm transition-colors hover:bg-muted/50 sm:px-6"
                      >
                        <span className="w-28 shrink-0 text-[13px] tabular-nums text-muted-foreground">
                          {eventWhen(e)}
                        </span>
                        <span className="min-w-0 truncate">{e.title}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title={t("Nothing scheduled")}
              description={
                enabled("agenda")
                  ? t("Upcoming family events will appear here.")
                  : t("The agenda is turned off for this family.")
              }
              action={
                enabled("agenda") ? (
                  <Link
                    href="/agenda"
                    className="text-sm font-medium text-primary hover:underline"
                  >
                    {t("Go to the agenda")}</Link>
                ) : null
              }
            />
          )}

          {/* Shortcuts */}
          {shortcuts.length ? (
            <nav aria-label={t("Shortcuts")} className="pt-4">
              <SectionHeader title={t("Shortcuts")} className="mb-3" />
              <ul className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                {shortcuts.map((m) => {
                  const Icon = shortcutIcons[m.path] ?? LayoutGrid;
                  return (
                    <li key={m.path}>
                      <Link
                        href={m.path}
                        className="flex h-11 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors hover:bg-secondary"
                      >
                        <Icon
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                        <span className="truncate">{m.title}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          ) : null}
        </section>

        {/* Supporting column */}
        <div className="min-w-0 space-y-8">
          <section aria-labelledby="open-tasks" className="space-y-3">
            <SectionHeader
              id="open-tasks"
              title={t("Open tasks")}
              action={
                enabled("tasks") ? (
                  <Link href="/tasks" className="hover:text-foreground">
                    {t("All tasks")}</Link>
                ) : null
              }
            />
            {tasks.length ? (
              <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
                {tasks.map((task) => {
                  const tone = priorityTone(task.priority);
                  return (
                    <li key={task.id}>
                      <Link
                        href="/tasks"
                        className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                      >
                        <span
                          aria-hidden
                          className="mt-0.5 size-4 shrink-0 rounded-[5px] border border-input"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{task.title}</span>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                            {task.dueAt ? (
                              <span className="tabular-nums">
                                {t("Due {date}", { date: relativeDay(task.dueAt) })}
                              </span>
                            ) : (
                              <span>{t("No due date")}</span>
                            )}
                          </span>
                        </span>
                        {tone ? (
                          <StatusLabel tone={tone}>
                            {t(task.priority)}
                          </StatusLabel>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                {t("No open tasks.")}</p>
            )}
          </section>

          <section aria-labelledby="notices" className="space-y-3">
            <SectionHeader
              id="notices"
              title={t("Announcements")}
              action={
                enabled("announcements") ? (
                  <Link href="/announcements" className="hover:text-foreground">
                    {t("All notices")}</Link>
                ) : null
              }
            />
            {announcements.length ? (
              <ul className="space-y-1">
                {announcements.map((a) => {
                  const tone = priorityTone(a.priority);
                  return (
                    <li key={a.id}>
                      <Link
                        href="/announcements"
                        className="flex items-center gap-3 rounded-lg px-1 py-2 text-sm transition-colors hover:bg-secondary"
                      >
                        <Megaphone
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate">{a.title}</span>
                        {tone ? (
                          <StatusLabel tone={tone}>{t(a.priority)}</StatusLabel>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                {t("No announcements.")}</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
