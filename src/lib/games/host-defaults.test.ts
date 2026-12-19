import { describe, expect, it } from "vitest";

import { hostDefaultsPatch } from "@/lib/games/host-defaults";
import { applySettingsPatch, DEFAULT_GAME_SETTINGS } from "@/lib/games/settings";

describe("hostDefaultsPatch", () => {
  it("maps Playroom preferences to game settings", () => {
    expect(
      hostDefaultsPatch({
        nameMode: "Randomized",
        timer: "30 seconds",
        scoring: "Classic",
        displayMode: "Presentation",
        sound: false,
        animations: true,
      }),
    ).toEqual({
      nameMode: "RANDOM",
      timerMode: "GLOBAL",
      timerSeconds: 30,
      scoringMode: "CLASSIC",
      displayMode: "PRESENTATION",
      sound: false,
      animations: true,
    });
  });

  it("keeps each question's own timer and ignores damaged values", () => {
    expect(hostDefaultsPatch({ timer: "Each question's own", scoring: "Turbo", nameMode: 3 })).toEqual({});
    expect(hostDefaultsPatch(null)).toEqual({});
    expect(hostDefaultsPatch(["x"])).toEqual({});
  });

  it("always produces a patch the lobby accepts", () => {
    const patch = hostDefaultsPatch({ timer: "60 seconds", nameMode: "Family names", scoring: "Relaxed" });
    expect(applySettingsPatch(DEFAULT_GAME_SETTINGS, patch, "LOBBY").ok).toBe(true);
  });
});
