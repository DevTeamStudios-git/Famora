"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, KeyRound, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { JOIN_CODE_LENGTH, sanitizeJoinCodeInput } from "@/lib/games/codes";
import { cn } from "@/lib/utils";
import { checkGameCode, getMyAvatar, joinGameSession, type CodeCheck } from "@/server/actions/game-session";
import { AvatarEditor } from "@/components/games/avatar/avatar-editor";
import { NameField } from "@/components/games/players/name";
import { LobbyLockedCard } from "@/components/games/live/lobby-locked";
import { QuizAvatar } from "@/components/games/avatar/quiz-avatar";
import { randomAvatar, type AvatarConfig } from "@/lib/games/avatar";
import { unlockAudio } from "@/components/games/live/sounds";
import { useT } from "@/lib/i18n/client";

/**
 * Six segmented boxes backed by one value: typing advances, Backspace goes
 * back, paste fills every box, letters are uppercased and characters a code
 * can never contain (0, O, 1, I, L…) are dropped.
 */
export function GameCodeInput({
  value,
  onChange,
  onComplete,
  invalid,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete?: (code: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const t = useT();
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(JOIN_CODE_LENGTH - 1, i))]?.focus();

  const write = (start: number, raw: string) => {
    const chars = sanitizeJoinCodeInput(raw);
    if (!chars) return;
    const next = (value.slice(0, start) + chars).slice(0, JOIN_CODE_LENGTH);
    onChange(next);
    focus(next.length);
    if (next.length === JOIN_CODE_LENGTH) onComplete?.(next);
  };

  return (
    <div
      role="group"
      aria-label={t("Game code")}
      className="flex justify-center gap-1.5 sm:gap-2.5"
      onPaste={(event) => {
        event.preventDefault();
        const chars = sanitizeJoinCodeInput(event.clipboardData.getData("text"));
        onChange(chars);
        focus(chars.length);
        if (chars.length === JOIN_CODE_LENGTH) onComplete?.(chars);
      }}
    >
      {Array.from({ length: JOIN_CODE_LENGTH }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={value[i] ?? ""}
          disabled={disabled}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          spellCheck={false}
          maxLength={JOIN_CODE_LENGTH}
          aria-label={t("Character {number} of {total}", { number: i + 1, total: JOIN_CODE_LENGTH })}
          aria-invalid={invalid || undefined}
          onFocus={(event) => {
            // Always type into the first empty box.
            if (i > value.length) focus(value.length);
            event.currentTarget.select();
          }}
          onChange={(event) => write(Math.min(i, value.length), event.currentTarget.value.slice(-JOIN_CODE_LENGTH))}
          onKeyDown={(event) => {
            if (event.key === "Backspace") {
              event.preventDefault();
              const cut = value[i] ? i : i - 1;
              if (cut < 0) return;
              onChange(value.slice(0, cut));
              focus(cut);
            } else if (event.key === "ArrowLeft") focus(i - 1);
            else if (event.key === "ArrowRight") focus(i + 1);
          }}
          className={cn(
            "h-14 w-11 rounded-xl border-2 bg-card text-center text-2xl font-semibold uppercase tabular-nums outline-none transition-colors sm:h-[72px] sm:w-14 sm:text-3xl",
            "focus:border-[var(--play-teal)] focus:ring-4 focus:ring-[var(--play-teal)]/15",
            invalid ? "border-[var(--play-coral)]" : value[i] ? "border-[var(--play-teal)]/50" : "border-input",
            i === 2 && "mr-2 sm:mr-4",
          )}
        />
      ))}
    </div>
  );
}

type Step =
  | { kind: "code" }
  | { kind: "avatar"; game: NonNullable<CodeCheck["game"]>; saved: AvatarConfig | null; start: AvatarConfig }
  | { kind: "locked" };

const STATUS_ERRORS: Partial<Record<CodeCheck["status"], string>> = {
  not_found: "No open game uses that code in your family. Check the code and try again.",
  started: "This game has already started.",
  finished: "This game has already finished.",
  full: "This game is full.",
  removed: "The host took you out of this game.",
  blocked: "This host has blocked you from their games.",
};

/**
 * Join in up to three steps: the code; then, for a new player in a game with
 * characters on, the character builder; or the "lobby locked" screen. A
 * player who is already in the game (or the host) goes straight back in.
 */
export function JoinForm({ initialCode = "" }: { initialCode?: string }) {
  const t = useT();
  const router = useRouter();
  const [code, setCode] = useState(() => sanitizeJoinCodeInput(initialCode));
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>({ kind: "code" });
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const autoTried = useRef(false);

  const enter = async (value: string, avatar?: AvatarConfig, saveAvatar?: boolean) => {
    const result = await joinGameSession({ code: value, ...(name ? { name } : {}), ...(avatar ? { avatar, saveAvatar } : {}) });
    if (!result.ok) {
      if (result.reason === "LOCKED") setStep({ kind: "locked" });
      else {
        // A name to correct: stay here, with the character as it is.
        if (result.reason || !name) setStep({ kind: "code" });
        setError(t(result.error));
      }
      return;
    }
    const { sessionId, role } = result.data;
    router.replace(role === "HOST" ? `/games/host/${sessionId}` : `/games/play/${sessionId}`);
  };

  const check = (value: string) => {
    if (value.length !== JOIN_CODE_LENGTH || pending) return;
    unlockAudio();
    setError(null);
    start(async () => {
      const result = await checkGameCode({ code: value });
      if (!result.ok) return void setError(t(result.error));
      const { status, game } = result.data;
      if (status === "locked") return void setStep({ kind: "locked" });
      const message = STATUS_ERRORS[status];
      if (message || !game) return void setError(t(message ?? STATUS_ERRORS.not_found!));
      // Already in (or hosting), or nothing to choose in this game: go in now.
      if (status !== "open" || (!game.avatarsEnabled && game.nameMode === "RANDOM")) return enter(value);
      const mine = game.savedAvatarAllowed ? await getMyAvatar() : null;
      const saved = mine?.ok ? mine.data.avatar : null;
      setStep({ kind: "avatar", game, saved, start: saved ?? randomAvatar() });
    });
  };

  const join = (avatar?: AvatarConfig, save?: boolean) => {
    if (pending) return;
    setError(null);
    start(() => enter(code, avatar, save));
  };

  // A full code in the link (?code=…) is checked straight away, once.
  useEffect(() => {
    if (autoTried.current || code.length !== JOIN_CODE_LENGTH) return;
    autoTried.current = true;
    check(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once for the linked code
  }, []);

  if (step.kind === "locked")
    return (
      <LobbyLockedCard
        onTryAgain={() => {
          setStep({ kind: "code" });
          check(code);
        }}
        pending={pending}
      />
    );

  if (step.kind === "avatar") {
    const { game, saved } = step;
    return (
      <div className="flex w-full max-w-5xl flex-col gap-5 rounded-3xl border border-border bg-card px-4 py-6 shadow-sm sm:px-8 sm:py-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-[12.5px] font-medium text-[var(--play-teal)]">{t("Step 2 of 2")}</p>
            <h1 className="text-[24px] font-semibold tracking-[-0.01em] sm:text-[26px]">{game.avatarsEnabled ? t("Create your character") : t("Choose your name")}</h1>
            <p className="text-[14px] text-muted-foreground">
              {t("{quiz} · hosted by {host}", { quiz: game.quizTitle, host: game.hostName })}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-[13px] tabular-nums">
            <Users className="size-3.5" aria-hidden />
            {t("{count} / {max} players", { count: game.playerCount, max: game.maxPlayers })}
          </span>
        </div>
        {game.nameMode === "FAMILY" ? (
          <div className="w-full max-w-md">
            <NameField value={name} onChange={setName} />
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-[13.5px] text-[var(--play-coral)]">{error}</p>
        ) : null}
        {saved ? (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--play-teal-soft)] p-3">
            <span className="flex size-12 items-end justify-center overflow-hidden rounded-full bg-card">
              <QuizAvatar avatar={saved} size={48} />
            </span>
            <p className="min-w-0 flex-1 text-[13.5px]">{t("Play as your saved character, or change it for this game.")}</p>
            <Button type="button" size="sm" loading={pending} onClick={() => join(saved, false)}>
              {t("Use my avatar")}
            </Button>
          </div>
        ) : null}
        {game.avatarsEnabled ? (
          <AvatarEditor
            initial={step.start}
            allowSave={game.savedAvatarAllowed}
            defaultSave={!saved}
            note={
              game.nameMode === "RANDOM"
                ? t("Names are random in this game, so this character is only used here and isn't saved.")
                : undefined
            }
            submitLabel={t("Save & join")}
            pending={pending}
            onSubmit={join}
            secondary={
              <Button type="button" variant="ghost" size="lg" onClick={() => setStep({ kind: "code" })}>
                <ArrowLeft aria-hidden /> {t("Back")}
              </Button>
            }
          />
        ) : (
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="lg" onClick={() => setStep({ kind: "code" })}>
              <ArrowLeft aria-hidden /> {t("Back")}
            </Button>
            <Button type="button" size="lg" loading={pending} onClick={() => join()}>{t("Join game")}</Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      className="flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-border bg-card px-5 py-8 text-center shadow-sm sm:px-8 sm:py-10"
      onSubmit={(event) => {
        event.preventDefault();
        check(code);
      }}
    >
      <span className="flex size-14 items-center justify-center rounded-2xl bg-[var(--play-teal-soft)] text-[var(--play-teal)]">
        <KeyRound className="size-7" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <h1 className="text-[26px] font-semibold tracking-[-0.01em]">{t("Join a game")}</h1>
        <p className="text-[14px] text-muted-foreground">{t("Enter the six characters shown on the host’s screen.")}</p>
      </div>
      <GameCodeInput
        value={code}
        onChange={(next) => {
          setCode(next);
          setError(null);
        }}
        onComplete={check}
        invalid={!!error}
        disabled={pending}
      />
      <p role="alert" className={cn("min-h-5 text-[13.5px]", error ? "text-[var(--play-coral)]" : "text-muted-foreground")}>
        {error || t("Letters and numbers only — no 0, O, 1, I or L.")}
      </p>
      <Button type="submit" size="lg" className="w-full" loading={pending} disabled={code.length !== JOIN_CODE_LENGTH}>
        {pending ? t("Joining…") : (
          <>
            {t("Join game")}{" "}<ArrowRight aria-hidden />
          </>
        )}
      </Button>
      <Link href="/games" className="text-[13px] text-muted-foreground hover:text-foreground hover:underline">
        {t("Back to Playroom")}
      </Link>
    </form>
  );
}
