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
  LOCK_EXPLANATIONS,
  SETTING_LOCK_CLASSES,
  isSettingEditable,
  type GameSettingKey,
  type GameSettings,
} from "@/lib/games/settings";
import { cn } from "@/lib/utils";
import { rerollGameNamesAction, updateGameSettings } from "@/server/actions/game-session";

type Draft = GameSettings;

const SCORING_HELP: Record<GameSettings["scoringMode"], string> = {
  STANDARD: "Correct answers earn the question's points plus a bonus for speed.",
  CLASSIC: "Correct answers earn the question's points. Speed doesn't matter.",
  RELAXED: "Smaller speed bonus and no streak bonus — friendlier for younger players.",
  CUSTOM: "Set your own base points, speed bonus and streak bonus.",
};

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
      if (!result.ok) return void toast.error(result.error);
      if (result.data.role === "HOST") onSaved(result.data);
      toast.success("Game settings saved.");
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
      if (!result.ok) return void toast.error(result.error);
      if (result.data.role === "HOST") onSaved(result.data);
      toast.success("Everyone has a new name.");
    });

  const field = { state, draft, set };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="sticky top-0 z-10 border-b border-border bg-popover px-5 py-4 sm:px-6">
          <DialogTitle>Game settings</DialogTitle>
          <DialogDescription>
            {state === "LOBBY"
              ? "Everything can be changed until you start the game."
              : "Some settings are locked now that the game has started."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-7 px-5 py-5 sm:px-6">
          <Section title="Player identity">
            <Row label="Player names" setting="nameMode" {...field}>
              <Segmented
                label="Player names"
                value={draft.nameMode}
                onChange={(v) => set("nameMode", v)}
                options={[
                  { value: "RANDOM", label: "Randomized" },
                  { value: "FAMILY", label: "Family names" },
                ]}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">
              {draft.nameMode === "RANDOM"
                ? "Players get a fun name like “Curious Panda” for this game. Only you see who is who."
                : "Players appear with their Famora name and photo."}
            </p>
            {view.settings.nameMode === "RANDOM" && draft.nameMode === "RANDOM" ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={reroll}
                  disabled={pending || state !== "LOBBY" || view.playerCount === 0}
                >
                  <Dices aria-hidden /> Re-roll names
                </Button>
                <span className="text-[12.5px] text-muted-foreground">
                  {state === "LOBBY" ? "Gives every player a new random name." : "Names are locked once the game starts."}
                </span>
              </div>
            ) : null}
          </Section>

          <Section title="Language">
            <Row label="Quiz language" setting="language" {...field}>
              <Segmented
                label="Quiz language"
                value={draft.language}
                onChange={(v) => set("language", v)}
                options={QUIZ_LANGUAGES.map((l) => ({ value: l.code, label: l.nativeLabel }))}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">Labels the language of the questions. Quiz content is never translated.</p>
          </Section>

          <Section title="Gameplay">
            <Row label="Timer" setting="timerMode" {...field}>
              <Segmented
                label="Timer"
                value={draft.timerMode}
                onChange={(v) => set("timerMode", v)}
                options={[
                  { value: "PER_QUESTION", label: "Each question's own" },
                  { value: "GLOBAL", label: "Same for all" },
                ]}
              />
            </Row>
            {draft.timerMode === "GLOBAL" ? (
              <Row label="Seconds per question" setting="timerSeconds" {...field}>
                <NumberField
                  className="w-24"
                  value={draft.timerSeconds}
                  min={MIN_TIME_LIMIT_SECONDS}
                  max={MAX_TIME_LIMIT_SECONDS}
                  onCommit={(v) => set("timerSeconds", v)}
                  disabled={!isSettingEditable("timerSeconds", state)}
                  aria-label="Seconds per question"
                />
              </Row>
            ) : null}
            <Toggle label="Shuffle questions" setting="shuffleQuestions" {...field} />
            <Toggle label="Shuffle answers" setting="shuffleAnswers" {...field} />
            <Row label="Reveal answers" setting="revealMode" {...field}>
              <Segmented
                label="Reveal answers"
                value={draft.revealMode}
                onChange={(v) => set("revealMode", v)}
                options={[
                  { value: "AUTO", label: "Automatically" },
                  { value: "MANUAL", label: "When I choose" },
                ]}
              />
            </Row>
            <Toggle label="Show explanations after each answer" setting="showExplanations" {...field} />
            <Row label="Leaderboard" setting="leaderboardFrequency" {...field}>
              <Segmented
                label="Leaderboard"
                value={draft.leaderboardFrequency}
                onChange={(v) => set("leaderboardFrequency", v)}
                options={[
                  { value: "EVERY", label: "After every question" },
                  { value: "EVERY_TWO", label: "Every 2 questions" },
                  { value: "END", label: "Only at the end" },
                ]}
              />
            </Row>
          </Section>

          <Section title="Scoring">
            <Row label="Scoring" setting="scoringMode" {...field}>
              <Segmented
                label="Scoring"
                value={draft.scoringMode}
                onChange={(v) => set("scoringMode", v)}
                options={[
                  { value: "STANDARD", label: "Standard" },
                  { value: "CLASSIC", label: "Classic" },
                  { value: "RELAXED", label: "Relaxed" },
                  { value: "CUSTOM", label: "Custom" },
                ]}
              />
            </Row>
            <p className="text-[12.5px] text-muted-foreground">{SCORING_HELP[draft.scoringMode]}</p>
            {draft.scoringMode === "CUSTOM" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Num label="Base points" setting="customBasePoints" min={0} max={2000} {...field} />
                <Num label="Speed bonus (%)" setting="customSpeedBonusPercent" min={0} max={100} {...field} />
                <Num label="Streak bonus (points)" setting="customStreakBonusPoints" min={0} max={500} {...field} />
                <Num label="Streak bonus cap (answers)" setting="customStreakCap" min={1} max={10} {...field} />
              </div>
            ) : null}
          </Section>

          <Section title="Participation">
            <div className="grid gap-3 sm:grid-cols-2">
              <Num label="Minimum players" setting="minPlayers" min={MIN_PLAYERS_LIMIT} max={MAX_PLAYERS_LIMIT} {...field} />
              <Num label="Maximum players" setting="maxPlayers" min={MIN_PLAYERS_LIMIT} max={MAX_PLAYERS_LIMIT} {...field} />
            </div>
            <Toggle label="Let players rejoin after disconnecting" setting="allowReconnect" {...field} />
            <Toggle label="Move on automatically after each answer" setting="autoAdvance" {...field} />
            {draft.autoAdvance ? (
              <Num label="Seconds before moving on" setting="autoAdvanceSeconds" min={3} max={30} {...field} />
            ) : null}
            <Toggle label="Allow pausing between questions" setting="allowPause" {...field} />
          </Section>

          <Section title="Presentation">
            <Toggle label="Sound effects" setting="sound" {...field} />
            <Toggle label="Transition sounds" setting="transitionSounds" {...field} />
            <Toggle label="Countdown ticks" setting="countdownSound" {...field} />
            <Toggle label="Animations" setting="animations" {...field} />
            <Row label="Display" setting="displayMode" {...field}>
              <Segmented
                label="Display"
                value={draft.displayMode}
                onChange={(v) => set("displayMode", v)}
                options={[
                  { value: "STANDARD", label: "Standard" },
                  { value: "PRESENTATION", label: "Presentation (big screen)" },
                ]}
              />
            </Row>
          </Section>
        </div>

        <DialogFooter className="sticky bottom-0 z-10 flex-col gap-2 border-t border-border bg-popover px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {confirmDiscard ? (
            <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-[13.5px]">Discard your unsaved changes?</span>
              <span className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setConfirmDiscard(false)}>
                  Keep editing
                </Button>
                <Button variant="destructive" size="sm" onClick={() => close(true)}>
                  Discard
                </Button>
              </span>
            </div>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={reset} disabled={pending}>
                <RotateCcw aria-hidden /> Reset to defaults
              </Button>
              <span className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
                <Button variant="outline" onClick={() => close()} disabled={pending}>
                  Cancel
                </Button>
                <Button onClick={save} loading={pending} disabled={!dirty}>
                  Save settings
                </Button>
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
  if (isSettingEditable(setting, state)) return null;
  return (
    <span className="flex items-center gap-1 text-[12px] text-muted-foreground" title={LOCK_EXPLANATIONS[SETTING_LOCK_CLASSES[setting]]}>
      <Lock className="size-3" aria-hidden />
      <span>{LOCK_EXPLANATIONS[SETTING_LOCK_CLASSES[setting]]}</span>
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

function Toggle({ label, setting, state, draft, set }: { label: string; setting: GameSettingKey } & FieldProps) {
  const id = `setting-${setting}`;
  const locked = !isSettingEditable(setting, state);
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
