import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpenCheck, KeyRound, PenLine, Presentation } from "lucide-react";

import { SectionHeader } from "@/components/core/page-header";
import { ActiveGamesList, RecentGamesList } from "@/components/games/game-history";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { QuizCard } from "@/components/games/quiz-card";
import { HeroIllustration, QuizoraMark, categoryStyle, quizAccent } from "@/components/games/visuals";
import { hasPermission } from "@/lib/authorization/authorization";
import { GameError, requireGameAccess } from "@/server/games/access";
import {
  listMyActiveGames,
  listQuizCategories,
  listQuizLibrary,
  listRecentGames,
  signQuizImages,
} from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Quizora · Playroom") };
}

export default async function QuizoraPage() {
  const t = await getT();
  let access;
  try {
    access = await requireGameAccess("games.read");
  } catch (error) {
    if (error instanceof GameError) return <PlayroomUnavailable message={error.message} />;
    throw error;
  }
  const [library, recent, active, categories] = await Promise.all([
    listQuizLibrary(),
    listRecentGames(6),
    listMyActiveGames(),
    listQuizCategories(),
  ]);
  const featured = library.slice(0, 6);
  const images = await signQuizImages(featured.map((q) => q.coverImagePath));
  const canCreate = hasPermission(access.membership, "games.create");
  const canHost = hasPermission(access.membership, "games.host");
  const canPlay = hasPermission(access.membership, "games.play");
  const counts = library.reduce<Record<string, number>>((acc, q) => {
    acc[q.category] = (acc[q.category] ?? 0) + 1;
    return acc;
  }, {});

  const quickActions = [
    canCreate && {
      href: "/games/create",
      newTab: true,
      title: t("Create quiz"),
      body: t("Write questions about anything, or anyone."),
      icon: PenLine,
      accent: "coral",
    },
    canPlay && {
      href: "/games/join",
      newTab: true,
      title: t("Join with code"),
      body: t("Enter the six characters on the host's screen."),
      icon: KeyRound,
      accent: "teal",
    },
    canHost && {
      href: "/games/library?ready=1",
      title: t("Host a game"),
      body: t("Pick a published quiz and open a waiting room."),
      icon: Presentation,
      accent: "amber",
    },
    {
      href: "/games/library",
      title: t("Browse family quizzes"),
      body:
        library.length === 1
          ? t("1 quiz in your library.")
          : t("{count} quizzes in your library.", { count: library.length }),
      icon: BookOpenCheck,
      accent: "blue",
    },
  ].filter(Boolean) as { href: string; newTab?: boolean; title: string; body: string; icon: typeof PenLine; accent: string }[];

  return (
    <div className="space-y-10">
      <Link href="/games" className="-mb-6 inline-flex min-h-8 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3.5" aria-hidden /> {t("Playroom")}
      </Link>
      <section className="play-stage relative overflow-hidden rounded-3xl">
        <div className="play-stage-texture absolute inset-0 opacity-60" aria-hidden />
        <div className="relative flex flex-col gap-8 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:p-10">
          <div className="max-w-xl space-y-4">
            <QuizoraMark className="text-[var(--play-stage-foreground)]" />
            <h1 className="text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] sm:text-[38px]">
              {t("Make it a game night.")}</h1>
            <p className="text-[15px] text-[var(--play-stage-muted)]">
              {t("Create quizzes, challenge your family and discover who knows everyone best.")}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {canCreate ? (
                <Link href="/games/create" target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--play-coral)] px-4 text-sm font-medium text-white hover:brightness-110 dark:text-[#141c29]">
                  <PenLine className="size-4" aria-hidden /> {" "}{t("Create a quiz")}</Link>
              ) : null}
              {canHost ? (
                <Link href="/games/library?ready=1" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white/10 px-4 text-sm font-medium hover:bg-white/15">
                  <Presentation className="size-4" aria-hidden /> {" "}{t("Host a game")}</Link>
              ) : null}
              {canPlay ? (
                <Link href="/games/join" target="_blank" rel="noopener" className="inline-flex h-10 items-center gap-2 rounded-lg bg-white/10 px-4 text-sm font-medium hover:bg-white/15">
                  <KeyRound className="size-4" aria-hidden /> {" "}{t("Join a game")}</Link>
              ) : null}
            </div>
          </div>
          <HeroIllustration className="mx-auto shrink-0 max-sm:hidden lg:mx-0 lg:mr-6" />
        </div>
      </section>

      <section aria-labelledby="quick-actions" className="space-y-3">
        <h2 id="quick-actions" className="sr-only">{t("Quick actions")}</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions.map((action) => (
            <li key={action.href}>
              <Link
                href={action.href}
                {...(action.newTab ? { target: "_blank", rel: "noopener" } : {})}
                data-accent={action.accent}
                className="group flex h-full flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-[var(--pa)]"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--pa-soft)] text-[var(--pa)]">
                  <action.icon className="size-5" aria-hidden />
                </span>
                <span className="space-y-1">
                  <span className="flex items-center gap-1 text-[15px] font-medium">
                    {action.title}
                    <ArrowRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </span>
                  <span className="block text-[13px] text-muted-foreground">{action.body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {active.length ? (
        <section className="space-y-3" aria-labelledby="continue-playing">
          <SectionHeader id="continue-playing" title={t("Continue playing")} />
          <ActiveGamesList games={active} />
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="library">
        <SectionHeader
          id="library"
          title={t("Quiz library")}
          action={
            <Link href="/games/library" className="font-medium text-primary hover:underline">
              {t("View all")}</Link>
          }
        />
        {featured.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {featured.map((quiz) => (
              <QuizCard key={quiz.id} quiz={quiz} imageUrl={quiz.coverImagePath ? images[quiz.coverImagePath] : null} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border px-6 py-12 text-center">
            <p className="text-[15px] font-medium">{t("No quizzes yet")}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t("Start with something only your family would know — whose turn it was to walk the dog, or where you went camping last summer.")}</p>
            {canCreate ? (
              <Link href="/games/create" target="_blank" rel="noopener" className="inline-flex h-9 items-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                {t("Create the first quiz")}</Link>
            ) : null}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="space-y-3" aria-labelledby="recent-games">
          <SectionHeader id="recent-games" title={t("Recent games")} />
          <RecentGamesList games={recent} />
        </section>
        <section className="space-y-3" aria-labelledby="categories">
          <SectionHeader id="categories" title={t("Categories")} />
          <ul className="flex flex-wrap gap-2">
            {[
              ...categories.builtIn.map((c) => ({ key: c.key, label: c.label })),
              ...categories.custom.map((c) => ({ key: c.name, label: c.name })),
            ].map((category) => {
              const { icon: Icon } = categoryStyle(category.key);
              return (
                <li key={category.key}>
                  <Link
                    href={`/games/library?category=${encodeURIComponent(category.key)}`}
                    data-accent={quizAccent(category.key, null)}
                    className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-card pl-2 pr-3 text-[13px] hover:border-[var(--pa)]"
                  >
                    <span className="flex size-6 items-center justify-center rounded-full bg-[var(--pa-soft)] text-[var(--pa)]">
                      <Icon className="size-3.5" aria-hidden />
                    </span>
                    {t(category.label)}
                    {counts[category.key] ? (
                      <span className="tabular-nums text-muted-foreground">{counts[category.key]}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
