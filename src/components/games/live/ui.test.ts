import { describe, expect, it } from "vitest";

import { stageAnnouncement } from "@/components/games/live/ui";

const base = { questionCount: 3, question: null, timing: { pausedAt: null } };

describe("stageAnnouncement", () => {
  it("reads out each new question with its number", () => {
    expect(
      stageAnnouncement({ ...base, state: "QUESTION_ACTIVE", question: { index: 1, prompt: "Who cooks best?" } }),
    ).toBe("Question 2 of 3: Who cooks best?");
  });

  it("says when the game is paused, whatever the stage", () => {
    expect(stageAnnouncement({ ...base, state: "LEADERBOARD", timing: { pausedAt: "2026-12-19T10:00:00Z" } })).toBe(
      "The game is paused.",
    );
  });

  it("covers the waiting room, reveal and the end", () => {
    expect(stageAnnouncement({ ...base, state: "LOBBY" })).toMatch(/Waiting room/);
    expect(stageAnnouncement({ ...base, state: "ANSWER_REVEAL" })).toBe("Answer revealed.");
    expect(stageAnnouncement({ ...base, state: "COMPLETED" })).toMatch(/results/);
  });
});
