"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowRight, KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { JOIN_CODE_LENGTH, sanitizeJoinCodeInput } from "@/lib/games/codes";
import { cn } from "@/lib/utils";
import { joinGameSession } from "@/server/actions/game-session";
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

export function JoinForm({ initialCode = "" }: { initialCode?: string }) {
  const t = useT();
  const router = useRouter();
  const [code, setCode] = useState(() => sanitizeJoinCodeInput(initialCode));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const autoTried = useRef(false);

  const join = (value: string) => {
    if (value.length !== JOIN_CODE_LENGTH || pending) return;
    unlockAudio();
    setError(null);
    start(async () => {
      const result = await joinGameSession({ code: value });
      if (!result.ok) {
        setError(t(result.error));
        return;
      }
      const { sessionId, role } = result.data;
      router.replace(role === "HOST" ? `/games/host/${sessionId}` : `/games/play/${sessionId}`);
    });
  };

  // A full code in the link (?code=…) joins straight away, once.
  useEffect(() => {
    if (autoTried.current || code.length !== JOIN_CODE_LENGTH) return;
    autoTried.current = true;
    join(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once for the linked code
  }, []);

  return (
    <form
      className="flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-border bg-card px-5 py-8 text-center shadow-sm sm:px-8 sm:py-10"
      onSubmit={(event) => {
        event.preventDefault();
        join(code);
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
        onComplete={join}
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
    </form>
  );
}
