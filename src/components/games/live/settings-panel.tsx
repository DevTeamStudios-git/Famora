"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Dices, Lock, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { NumberField, Segmented } from "@/components/games/editor/fields";
import {
  MAX_PLAYERS_LIMIT,
  MAX_TIME_LIMIT_SECONDS,
  MIN_PLAYERS_LIMIT,
  MIN_TIME_LIMIT_SECONDS,
  QUIZ_LANGUAGES,
  type SessionState,
} from "@/lib/games/constants";
import type { HostView } from "@/lib/games/projections";
import {
  DEFAULT_GAME_SETTINGS,
  SETTING_LOCK_CLASSES,
  isSettingEditable,
  type GameSettingKey,
  type GameSettings,
} from "@/lib/games/settings";
import { cn } from "@/lib/utils";
import { rerollGameNamesAction, setLobbyLock, updateGameSettings } from "@/server/actions/game-session";
import { useT } from "@/lib/i18n/client";
import type { SettingLockClass, ScoringMode } from "@/lib/games/settings";

type Draft = GameSettings;

function scoringHelp(mode: ScoringMode, t: (key: string) => string): string {
  switch (mode) {
    case "STANDARD":
      return t("Correct answers earn the question's points plus a bonus for speed.");
    case "CLASSIC":
      return t("Correct answers earn the question's points. Speed doesn't matter.");
    case "RELAXED":
      return t("Smaller speed bonus and no streak bonus — friendlier for younger players.");
    case "CUSTOM":
      return t("Set your own base points, speed bonus and streak bonus.");
  }
}

function lockExplanation(lock: SettingLockClass, t: (key: string) => string): string {
  switch (lock) {
    case "LOBBY_ONLY":
      return t("Locked once the game starts so scoring, order, timing, language and player names stay fair.");
    case "BETWEEN_QUESTIONS":
      return t("Can only be changed between questions.");
    case "ANYTIME":
      return t("Can be changed at any time.");
  }
}

export function SettingsPanel({
  open,
  onOpenChange,
  view,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: HostView;
  onSaved: (view: HostView) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<Draft>(view.settings);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pending, start] = useTransition();
  const state = view.state;

  const changed = useMemo(
    () => (Object.keys(SETTING_LOCK_CLASSES) as GameSettingKey[]).filter((k) => draft[k] !== view.settings[k]),
    [draft, view.settings],
  );
  const dirty = changed.length > 0;

  const set = <K extends GameSettingKey>(key: K, value: GameSettings[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const close = (force = false) => {
    if (dirty && !force) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setDraft(view.settings);
    onOpenChange(false);
  };

  const save = () =>
    start(async () => {
      const patch = Object.fromEntries(changed.map((k) => [k, draft[k]]));
      const result = await updateGameSettings({ sessionId: view.sessionId, settings: patch });
      if (!result.ok) return void toast.error(t(result.error));
      if (result.data.role === "HOST") onSaved(result.data);
      toast.success(t("Game settings saved."));
      setConfirmDiscard(false);
      onOpenChange(false);
    });

  const reset = () =>
    setDraft((d) => {
      const next = { ...d };
      for (const key of Object.keys(SETTING_LOCK_CLASSES) as GameSettingKey[])
        if (isSettingEditable(key, state) && key !== "language")
          (next as Record<string, unknown>)[key] = DEFAULT_GAME_SETTINGS[key];
      return next;
    });

  const reroll = () =>
    start(async () => {
      const result = await rerollGameNamesAction({ sessionId: view.sessionId });
      if (!result.ok) return void toast.error(t(result.error));
      if (result.data.role === "HOST") onSaved(result.data);
      toast.success(t("Everyone has a new name."));
    });

  const field = { state, draft, set };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="sticky top-0 z-10 border-b border-border bg-popover px-5 py-4 sm:px-6">
          <DialogTitle>{t("Game settings")}</DialogTitle>
          <DialogDescription>
            {state === "LOBBY"
              ? t("Everything can be changed until you start the game.")
              : t("Some settings are locked now that the game has started.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-7 px-5 py-5 sm:px-6">
          <Section title={t("Players")}>
            <Row label={t("Player names")} setting="nameMode" {...field}>
              <Segmented
                label={t("Player names")}
                value={draft.nameMode}
                onChange={(v) => set("nameMode", v)}
                options={[
                  { value: "RANDOM", label: t("Randomized") },
                  { value: "FAMILY", label: t("Family names") },
                ]}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">
              {draft.nameMode === "RANDOM"
                ? t("Players get a fun name like “Curious Panda” for this game. Only you see who is who.")
                : t("Players use their Famora name and photo, or choose another name. Only you see who is who.")}
            </p>
            {view.settings.nameMode === "RANDOM" && draft.nameMode === "RANDOM" ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={reroll}
                  disabled={pending || state !== "LOBBY" || view.playerCount === 0}
                >
                  <Dices aria-hidden /> {" "}{t("Re-roll names")}</Button>
                <span className="text-[12.5px] text-muted-foreground">
                  {state === "LOBBY" ? t("Gives every player a new random name.") : t("Names are locked once the game starts.")}
                </span>
              </div>
            ) : null}
            <Toggle label={t("Custom player characters")} setting="avatarsEnabled" {...field} />
            <p className="text-[12.5px] text-muted-foreground">
              {draft.avatarsEnabled
                ? t("Players design a cartoon character before joining.")
                : t("Players get a simple badge instead of a character.")}
            </p>
            {draft.avatarsEnabled ? (
              <>
                <Toggle
                  label={t("Use players' saved characters")}
                  setting="useSavedAvatars"
                  {...field}
                  disabled={draft.nameMode === "RANDOM"}
                />
                {draft.nameMode === "RANDOM" ? (
                  <p className="text-[12.5px] text-muted-foreground">
                    {t("Off with random names: a familiar character would give players away.")}
                  </p>
                ) : null}
              </>
            ) : null}
            <LobbyLockRow view={view} onSaved={onSaved} />
            <Toggle label={t("Lock the lobby automatically when the game starts")} setting="autoLockOnStart" {...field} />
          </Section>

          <Section title={t("Language")}>
            <Row label={t("Quiz language")} setting="language" {...field}>
              <Segmented
                label={t("Quiz language")}
                value={draft.language}
                onChange={(v) => set("language", v)}
                options={QUIZ_LANGUAGES.map((l) => ({ value: l.code, label: l.nativeLabel }))}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">{t("Labels the language of the questions. Quiz content is never translated.")}</p>
          </Section>

          <Section title={t("Gameplay")}>
            <Row label={t("Timer")} setting="timerMode" {...field}>
              <Segmented
                label={t("Timer")}
                value={draft.timerMode}
                onChange={(v) => set("timerMode", v)}
                options={[
                  { value: "PER_QUESTION", label: t("Each question's own") },
                  { value: "GLOBAL", label: t("Same for all") },
                ]}
              />
            </Row>
            {draft.timerMode === "GLOBAL" ? (
              <Row label={t("Seconds per question")} setting="timerSeconds" {...field}>
                <NumberField
                  className="w-24"
                  value={draft.timerSeconds}
                  min={MIN_TIME_LIMIT_SECONDS}
                  max={MAX_TIME_LIMIT_SECONDS}
                  onCommit={(v) => set("timerSeconds", v)}
                  disabled={!isSettingEditable("timerSeconds", state)}
                  aria-label={t("Seconds per question")}
                />
              </Row>
            ) : null}
            <Toggle label={t("Shuffle questions")} setting="shuffleQuestions" {...field} />
            <Toggle label={t("Shuffle answers")} setting="shuffleAnswers" {...field} />
            <Row label={t("Reveal answers")} setting="revealMode" {...field}>
              <Segmented
                label={t("Reveal answers")}
                value={draft.revealMode}
                onChange={(v) => set("revealMode", v)}
                options={[
                  { value: "AUTO", label: t("Automatically") },
                  { value: "MANUAL", label: t("When I choose") },
                ]}
              />
            </Row>
            <Toggle label={t("Show explanations after each answer")} setting="showExplanations" {...field} />
            <Row label={t("Leaderboard")} setting="leaderboardFrequency" {...field}>
              <Segmented
                label={t("Leaderboard")}
                value={draft.leaderboardFrequency}
                onChange={(v) => set("leaderboardFrequency", v)}
                options={[
                  { value: "EVERY", label: t("After every question") },
                  { value: "EVERY_TWO", label: t("Every 2 questions") },
                  { value: "END", label: t("Only at the end") },
                ]}
              />
            </Row>
          </Section>

          <Section title={t("Scoring")}>
            <Row label={t("Scoring")} setting="scoringMode" {...field}>
              <Segmented
                label={t("Scoring")}
                value={draft.scoringMode}
                onChange={(v) => set("scoringMode", v)}
                options={[
                  { value: "STANDARD", label: t("Standard") },
                  { value: "CLASSIC", label: t("Classic") },
                  { value: "RELAXED", label: t("Relaxed") },
                  { value: "CUSTOM", label: t("Custom") },
                ]}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">{scoringHelp(draft.scoringMode, t)}</p>
            {draft.scoringMode === "CUSTOM" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Num label={t("Base points")} setting="customBasePoints" min={0} max={2000} {...field} />
                <Num label={t("Speed bonus (%)")} setting="customSpeedBonusPercent" min={0} max={100} {...field} />
                <Num label={t("Streak bonus (points)")} setting="customStreakBonusPoints" min={0} max={500} {...field} />
                <Num label={t("Streak bonus cap (answers)")} setting="customStreakCap" min={1} max={10} {...field} />
              </div>
            ) : null}
          </Section>

          <Section title={t("Participation")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Num label={t("Minimum players")} setting="minPlayers" min={MIN_PLAYERS_LIMIT} max={MAX_PLAYERS_LIMIT} {...field} />
              <Num label={t("Maximum players")} setting="maxPlayers" min={MIN_PLAYERS_LIMIT} max={MAX_PLAYERS_LIMIT} {...field} />
            </div>
            <Toggle label={t("Let players rejoin after disconnecting")} setting="allowReconnect" {...field} />
            <Toggle label={t("Move on automatically after each answer")} setting="autoAdvance" {...field} />
            {draft.autoAdvance ? (
              <Num label={t("Seconds before moving on")} setting="autoAdvanceSeconds" min={3} max={30} {...field} />
            ) : null}
            <Toggle label={t("Allow pausing between questions")} setting="allowPause" {...field} />
          </Section>

          <Section title={t("Presentation")}>
            <Toggle label={t("Sound effects")} setting="sound" {...field} />
            <Toggle label={t("Transition sounds")} setting="transitionSounds" {...field} />
            <Toggle label={t("Countdown ticks")} setting="countdownSound" {...field} />
            <Toggle label={t("Animations")} setting="animations" {...field} />
            <Row label={t("Display")} setting="displayMode" {...field}>
              <Segmented
                label={t("Display")}
                value={draft.displayMode}
                onChange={(v) => set("displayMode", v)}
                options={[
                  { value: "STANDARD", label: t("Standard") },
                  { value: "PRESENTATION", label: t("Presentation (big screen)") },
                ]}
              />
            </Row>
          </Section>
        </div>

        <DialogFooter className="sticky bottom-0 z-10 flex-col gap-2 border-t border-border bg-popover px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {confirmDiscard ? (
            <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-[13.5px]">{t("Discard your unsaved changes?")}</span>
              <span className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>
                  {t("Keep editing")}</Button>
                <Button variant="destructive" size="sm" onClick={() => close(true)}>
                  {t("Discard")}</Button>
              </span>
            </div>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={reset} disabled={pending}>
                <RotateCcw aria-hidden /> {" "}{t("Reset to defaults")}</Button>
              <span className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
                <Button variant="outline" onClick={() => close()} disabled={pending}>
                  {t("Cancel")}</Button>
                <Button onClick={save} loading={pending} disabled={!dirty}>
                  {t("Save settings")}</Button>
              </span>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type FieldProps = {
  state: SessionState;
  draft: Draft;
  set: <K extends GameSettingKey>(key: K, value: GameSettings[K]) => void;
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function LockNote({ setting, state }: { setting: GameSettingKey; state: SessionState }) {
  const t = useT();
  if (isSettingEditable(setting, state)) return null;
  const explanation = lockExplanation(SETTING_LOCK_CLASSES[setting], t);
  return (
    <span className="flex items-center gap-1 text-[12px] text-muted-foreground" title={explanation}>
      <Lock className="size-3" aria-hidden />
      <span>{explanation}</span>
    </span>
  );
}

function Row({ label, setting, state, children }: { label: string; setting: GameSettingKey; children: React.ReactNode } & FieldProps) {
  const locked = !isSettingEditable(setting, state);
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium">{label}</p>
      <fieldset disabled={locked} aria-label={label} className={cn(locked && "pointer-events-none opacity-60")}>
        {children}
      </fieldset>
      <LockNote setting={setting} state={state} />
    </div>
  );
}

/** The live lock: applies at once (it is not part of the saved draft). */
function LobbyLockRow({ view, onSaved }: { view: HostView; onSaved: (view: HostView) => void }) {
  const t = useT();
  const [pending, start] = useTransition();
  const finished = view.state === "COMPLETED" || view.state === "CANCELLED";
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor="lobby-lock" className="text-[13.5px]">
          {t("Lock lobby")}
        </label>
        <Switch
          id="lobby-lock"
          checked={view.lobby.locked}
          disabled={pending || finished}
          onCheckedChange={(locked) =>
            start(async () => {
              const result = await setLobbyLock({ sessionId: view.sessionId, locked });
              if (!result.ok) return void toast.error(t(result.error));
              if (result.data.role === "HOST") onSaved(result.data);
            })
          }
        />
      </div>
      <p className="text-[12px] text-muted-foreground">
        {t("Applies right away. Players already in the game can always rejoin.")}
      </p>
    </div>
  );
}

function Toggle({
  label,
  setting,
  state,
  draft,
  set,
  disabled,
}: { label: string; setting: GameSettingKey; disabled?: boolean } & FieldProps) {
  const id = `setting-${setting}`;
  const locked = !isSettingEditable(setting, state) || !!disabled;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={id} className={cn("text-[13.5px]", locked && "opacity-60")}>
          {label}
        </label>
        <Switch
          id={id}
          checked={draft[setting] === true}
          disabled={locked}
          onCheckedChange={(v) => set(setting, v as never)}
        />
      </div>
      <LockNote setting={setting} state={state} />
    </div>
  );
}

function Num({
  label,
  setting,
  min,
  max,
  state,
  draft,
  set,
}: { label: string; setting: GameSettingKey; min: number; max: number } & FieldProps) {
  const id = `setting-${setting}`;
  const locked = !isSettingEditable(setting, state);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={cn("block text-[13px] font-medium", locked && "opacity-60")}>
        {label}
      </label>
      <NumberField
        id={id}
        className="w-28"
        value={draft[setting] as number}
        min={min}
        max={max}
        disabled={locked}
        onCommit={(v) => set(setting, v as never)}
      />
      <LockNote setting={setting} state={state} />
    </div>
  );
}
