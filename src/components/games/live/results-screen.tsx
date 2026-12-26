"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { BookOpen, Check, ChevronDown, Clock3, Flame, RotateCcw, Target, Trophy, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ResultsView } from "@/lib/games/projections";
import { OPTION_LABELS } from "@/lib/games/constants";
import { PollResults } from "@/components/games/live/slides/poll";
import { cn } from "@/lib/utils";
import { createGameSession, removeGamePlayer } from "@/server/actions/game-session";
import { ManagePlayers } from "@/components/games/players/manage-players";
import { playCue } from "@/components/games/live/sounds";
import { Leaderboard, PlayerAvatar, StagePanel } from "@/components/games/live/ui";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { PinMap } from "@/components/games/live/slides/pin-map";
import { useT } from "@/lib/i18n/client";

export function ResultsScreen({ results, canHost }: { results: ResultsView; canHost: boolean }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [blocking, setBlocking] = useState(false);
  const real = new Map(results.identities?.map((player) => [player.participantId, player.memberName]));
  const [details, setDetails] = useState(false);
  const cancelled = results.state === "CANCELLED";
  // Nobody wins on zero points.
  const winners = results.standings.filter((s) => s.rank === 1 && s.score > 0);
  const me = results.me;

  useEffect(() => {
    if (!cancelled) playCue("finish", true);
  }, [cancelled]);

  const playAgain = () =>
    start(async () => {
      if (!results.quizId) return void toast.error(t("This quiz is no longer available."));
      const result = await createGameSession({ quizId: results.quizId });
      if (!result.ok) return void toast.error(t(result.error));
      router.push(`/games/host/${result.data.sessionId}`);
    });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {cancelled ? (
        <StagePanel className="px-6 py-10 text-center">
          <h1 className="text-[26px] font-semibold">{t("This game was closed")}</h1>
          <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]">
            {t("{host} closed “{title}” before it finished.", { host: results.hostName, title: results.quizTitle })}</p>
        </StagePanel>
      ) : (
        <StagePanel className="px-6 py-9 text-center sm:py-12">
          <p className="text-[13px] font-medium uppercase tracking-[0.08em] text-[var(--play-stage-muted)]">{results.quizTitle}</p>
          {winners.length ? (
            <>
              <div className="mt-6 flex flex-wrap justify-center gap-6">
                {winners.map((w) => (
                  <div key={w.participantId} className="flex flex-col items-center gap-3">
                    {w.avatar ? (
                      <div className="quizora-avatar-pop relative w-[112px] sm:w-[132px]">
                        <span className="absolute inset-x-1 bottom-0 h-5 rounded-[50%] bg-[var(--play-amber)]/35 blur-[2px]" aria-hidden />
                        <QuizAvatar avatar={w.avatar} variant="full" title={w.name} className="relative h-auto w-full" />
                      </div>
                    ) : (
                      <div className="relative">
                        <span className="absolute -inset-2 rounded-full border-[3px] border-[var(--play-amber)]" aria-hidden />
                        <span className="absolute -inset-4 rounded-full border border-dashed border-[var(--play-amber)]/50" aria-hidden />
                        <PlayerAvatar token={w.avatarToken} imageUrl={w.avatarPath} name={w.name} size={92} />
                      </div>
                    )}
                    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--play-amber)] px-3 py-1 text-[13px] font-semibold text-[#141c29]">
                      <Trophy className="size-3.5" aria-hidden /> {winners.length > 1 ? t("Joint winner") : t("Winner")}
                    </span>
                  </div>
                ))}
              </div>
              <h1 className="mt-5 text-[28px] font-semibold leading-tight sm:text-[36px]">
                {winners.length > 1
                  ? t("{names} share the win!", { names: winners.map((w) => w.name).join(" & ") })
                  : t("{name} wins!", { name: winners[0].name })}
              </h1>
              <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]">
                {results.questionCount === 1
                  ? t("{score} points · {count} question", {
                      score: winners[0].score.toLocaleString(),
                      count: results.questionCount,
                    })
                  : t("{score} points · {count} questions", {
                      score: winners[0].score.toLocaleString(),
                      count: results.questionCount,
                    })}
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-3 text-[28px] font-semibold">{t("Game over")}</h1>
              {results.standings.length ? (
                <p className="mt-1 text-[15px] text-[var(--play-stage-muted)]">{t("Nobody scored this time. Ready for a rematch?")}</p>
              ) : null}
            </>
          )}
        </StagePanel>
      )}

      {me && !cancelled ? (
        <section aria-labelledby="recap" className="rounded-3xl border border-border bg-card p-5 sm:p-6">
          <h2 id="recap" className="text-[17px] font-semibold">
            {t("Your game")}{" "}<span className="text-muted-foreground">· {t("#{rank} of {total}", { rank: me.rank, total: results.standings.length })}</span>
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={Trophy} label={t("Score")} value={me.stats.score.toLocaleString()} />
            <Stat
              icon={Target}
              label={t("Accuracy")}
              value={`${me.stats.accuracy}%`}
              hint={`${t("{count} correct", { count: me.stats.correct })} · ${t("{count} wrong", { count: me.stats.incorrect })}${
                me.stats.unanswered
                  ? ` · ${t("{count} missed", { count: me.stats.unanswered })}`
                  : ""
              }`}
            />
            <Stat icon={Clock3} label={t("Average answer")} value={me.stats.averageResponseMs === null ? "—" : `${(me.stats.averageResponseMs / 1000).toFixed(1)}s`} />
            <Stat icon={Flame} label={t("Best streak")} value={String(me.stats.bestStreak)} />
          </dl>
        </section>
      ) : null}

      {results.standings.length ? (
        <section aria-labelledby="rankings" className="space-y-3">
          <h2 id="rankings" className="text-[17px] font-semibold">
            {cancelled ? t("Scores when the game closed") : t("Final rankings")}
          </h2>
          <Leaderboard rows={results.standings} />
        </section>
      ) : null}

      {results.questions.length ? (
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setDetails((d) => !d)}
            aria-expanded={details}
            className="flex items-center gap-2 text-[15px] font-semibold"
          >
            <ChevronDown className={cn("size-4 transition-transform", details && "rotate-180")} aria-hidden />
            {t("Question by question")}</button>
          {details ? (
            <ol className="space-y-2">
              {results.questions.map((q, i) => (
                <li key={q.index} className="rounded-2xl border border-border bg-card p-4">
                  <p className="text-[12.5px] text-muted-foreground">
                    {t("Question {number} · {correct} of {answered} correct", { number: i + 1, correct: q.correctCount, answered: q.answeredCount })}</p>
                  <p className="mt-1 text-[15px] font-medium">{q.prompt}</p>
                  {q.pin?.imageUrl ? (
                    <div className="mt-3">
                      <PinMap
                        src={q.pin.imageUrl}
                        label={q.prompt}
                        className="max-h-[40vh]"
                        circle={{ target: q.pin.target, radius: q.pin.radius }}
                        markers={[
                          { ...q.pin.target, kind: "target", label: t("Right spot") },
                          ...(q.pin.mine ? [{ ...q.pin.mine, kind: "mine" as const, label: t("Your pin") }] : []),
                        ]}
                      />
                    </div>
                  ) : null}
                  <p className="mt-2 flex items-start gap-1.5 text-[13.5px]">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--play-green)]" aria-hidden />
                    <span>
                      <span className="sr-only">{t("Correct answer:")}</span>
                      {q.type === "MAP_PIN" ? t("The spot marked on the picture") : q.correctAnswers.join(q.type === "PUZZLE" ? " → " : ", ")}
                    </span>
                  </p>
                  {q.myAnswer ? (
                    <p className="mt-1 flex items-start gap-1.5 text-[13.5px] text-muted-foreground">
                      {q.myAnswer.status === "CORRECT" ? (
                        <Check className="mt-0.5 size-4 shrink-0 text-[var(--play-green)]" aria-hidden />
                      ) : (
                        <X className="mt-0.5 size-4 shrink-0 text-[var(--play-coral)]" aria-hidden />
                      )}
                      {q.pin?.mine
                        ? q.myAnswer.status === "CORRECT"
                          ? t("You: inside the circle")
                          : t("You: outside the circle")
                        : t("You: {answer}", { answer: q.myAnswer.optionTexts.length ? q.myAnswer.optionTexts.join(q.type === "PUZZLE" ? " → " : ", ") : t("no answer") })}
                      {q.myAnswer.points ? ` · +${q.myAnswer.points.toLocaleString()}` : ""}
                    </p>
                  ) : null}
                  {q.explanation ? <p className="mt-2 text-[13px] text-muted-foreground">{q.explanation}</p> : null}
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}

      {results.polls.length ? (
        <section aria-labelledby="polls" className="space-y-3">
          <h2 id="polls" className="text-[17px] font-semibold">{t("Polls")}</h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {results.polls.map((poll) => (
              <li key={poll.index} className="space-y-3 rounded-2xl border border-border bg-card p-4">
                <p className="text-[15px] font-medium">{poll.prompt}</p>
                <PollResults
                  options={poll.options.map((o, i) => ({ id: String(i), label: OPTION_LABELS[i], text: o.text }))}
                  votes={Object.fromEntries(poll.options.map((o, i) => [String(i), o.votes]))}
                  voterCount={poll.answeredCount}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex flex-wrap justify-center gap-2 border-t border-border pt-5">
        {results.isHost && canHost && results.quizId ? (
          <Button size="lg" onClick={playAgain} loading={pending}>
            {pending ? null : <RotateCcw aria-hidden />} {" "}{t("Play again")}</Button>
        ) : null}
        {results.identities && results.standings.length ? (
          <ManagePlayers
            over
            players={results.standings.map((row) => ({ id: row.participantId, name: row.name, realName: real.get(row.participantId) ?? row.name }))}
            busy={blocking}
            onRemove={async (participantId, block) => {
              setBlocking(true);
              const result = await removeGamePlayer({ sessionId: results.sessionId, participantId, block });
              setBlocking(false);
              if (!result.ok) toast.error(t(result.error));
              return result.ok;
            }}
          />
        ) : null}
        <Button variant="outline" size="lg" asChild>
          <Link href="/games/library">
            <BookOpen aria-hidden /> {" "}{t("Quiz library")}</Link>
        </Button>
        <Button variant="ghost" size="lg" asChild>
          <Link href="/games">{t("Back to Playroom")}</Link>
        </Button>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Trophy; label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 p-3">
      <dt className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <Icon className="size-3.5" aria-hidden /> {label}
      </dt>
      <dd className="mt-1 text-[20px] font-semibold tabular-nums">{value}</dd>
      {hint ? <dd className="text-[12px] text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}
