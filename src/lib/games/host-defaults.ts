// A host's personal Playroom preferences (Settings → Playroom) turned into
// the starting settings of every game they create. Unknown or damaged values
// are ignored, so a bad preference never blocks hosting.

import type { GameSettingsPatch } from "@/lib/games/settings";

const SCORING = { Standard: "STANDARD", Classic: "CLASSIC", Relaxed: "RELAXED" } as const;

export function hostDefaultsPatch(preferences: unknown): GameSettingsPatch {
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) return {};
  const p = preferences as Record<string, unknown>;
  const patch: GameSettingsPatch = {};
  if (p.nameMode === "Randomized") patch.nameMode = "RANDOM";
  else if (p.nameMode === "Family names") patch.nameMode = "FAMILY";
  const seconds = typeof p.timer === "string" ? /^(\d+) seconds$/.exec(p.timer)?.[1] : undefined;
  if (seconds) {
    patch.timerMode = "GLOBAL";
    patch.timerSeconds = Number(seconds);
  }
  if (typeof p.scoring === "string" && p.scoring in SCORING) patch.scoringMode = SCORING[p.scoring as keyof typeof SCORING];
  if (p.displayMode === "Presentation") patch.displayMode = "PRESENTATION";
  else if (p.displayMode === "Standard") patch.displayMode = "STANDARD";
  if (typeof p.sound === "boolean") patch.sound = p.sound;
  if (typeof p.animations === "boolean") patch.animations = p.animations;
  return patch;
}
