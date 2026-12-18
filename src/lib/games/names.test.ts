import { describe, expect, it } from "vitest";
import {
  MAX_UNIQUE_GAME_NAMES,
  NAME_ADJECTIVES,
  NAME_ANIMALS,
  drawAvatarToken,
  drawGameName,
  isAvatarToken,
  isCuratedGameName,
  rerollGameNames,
} from "@/lib/games/names";
import { createSeededRandom } from "@/lib/games/random";

describe("randomized game names", () => {
  it("uses curated, duplicate-free word lists without inappropriate words", () => {
    expect(new Set(NAME_ADJECTIVES).size).toBe(NAME_ADJECTIVES.length);
    expect(new Set(NAME_ANIMALS).size).toBe(NAME_ANIMALS.length);
    const blocked = /^(fat|ugly|dumb|stupid|lazy|stinky|smelly|hairy|crazy|weird|silly|pig|rat|donkey|cow|skunk|weasel|snake|slug|ass)$/i;
    for (const word of [...NAME_ADJECTIVES, ...NAME_ANIMALS]) expect(word).not.toMatch(blocked);
    expect(MAX_UNIQUE_GAME_NAMES).toBeGreaterThanOrEqual(50 * 20);
  });

  it("draws unique names within a session", () => {
    const random = createSeededRandom(7);
    const taken: string[] = [];
    for (let i = 0; i < 50; i++) taken.push(drawGameName(taken, random));
    expect(new Set(taken.map((n) => n.toLowerCase())).size).toBe(50);
    taken.forEach((name) => expect(isCuratedGameName(name)).toBe(true));
  });

  it("still finds a free name when almost every name is taken", () => {
    const all = NAME_ADJECTIVES.flatMap((a) => NAME_ANIMALS.map((n) => `${a} ${n}`));
    const free = all.pop()!;
    expect(drawGameName(all, createSeededRandom(1))).toBe(free);
    expect(() => drawGameName([...all, free], createSeededRandom(1))).toThrow();
  });

  it("re-roll gives everyone a new, unique name", () => {
    const participants = [
      { id: "p1", gameName: "Curious Panda" },
      { id: "p2", gameName: "Cosmic Fox" },
      { id: "p3", gameName: null },
    ];
    const names = rerollGameNames(participants, createSeededRandom(42));
    expect(names.size).toBe(3);
    expect(new Set(names.values()).size).toBe(3);
    expect(names.get("p1")).not.toBe("Curious Panda");
    expect(names.get("p2")).not.toBe("Cosmic Fox");
  });

  it("assigns valid avatar tokens, preferring unused ones", () => {
    const random = createSeededRandom(3);
    const tokens: string[] = [];
    for (let i = 0; i < 48; i++) tokens.push(drawAvatarToken(tokens, random));
    expect(new Set(tokens).size).toBe(48);
    expect(tokens.every(isAvatarToken)).toBe(true);
    expect(isAvatarToken(drawAvatarToken(tokens, random))).toBe(true);
    expect(isAvatarToken("bolt-pink")).toBe(false);
  });
});
