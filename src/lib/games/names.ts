// Randomized, family-friendly game names ("Curious Panda") and abstract
// avatar tokens. Names never replace a member's Famora account name; they
// live only on the QuizParticipant row for one session.
//
// The word lists are curated: every adjective must read kindly in front of
// every animal. Avoid words that describe bodies, intelligence, smell or
// laziness, and animals commonly used as insults.

import { randomIndex, type RandomSource } from "@/lib/games/random";

export const NAME_ADJECTIVES = [
  "Brave", "Breezy", "Bright", "Bouncy", "Captain", "Cheerful", "Clever", "Cosmic",
  "Cozy", "Curious", "Daring", "Dazzling", "Friendly", "Frosty", "Gentle", "Golden",
  "Happy", "Jolly", "Lucky", "Merry", "Mighty", "Nimble", "Peppy", "Pixel",
  "Plucky", "Rocket", "Snappy", "Sparkly", "Speedy", "Starry", "Sunny", "Swift",
  "Thunder", "Turbo", "Velvet", "Witty", "Zippy", "Comet", "Maple", "Radiant",
];

export const NAME_ANIMALS = [
  "Badger", "Beaver", "Bison", "Chipmunk", "Dolphin", "Falcon", "Firefly", "Flamingo",
  "Fox", "Gecko", "Giraffe", "Hamster", "Hedgehog", "Kiwi", "Koala", "Lemur",
  "Lion", "Llama", "Moose", "Narwhal", "Octopus", "Otter", "Owl", "Panda",
  "Parrot", "Penguin", "Puffin", "Rabbit", "Raccoon", "Robin", "Seal", "Squirrel",
  "Tiger", "Turtle", "Walrus", "Whale", "Wolf", "Yak", "Zebra", "Bear",
];

export const AVATAR_SHAPES = ["spark", "wave", "leaf", "star", "moon", "drop", "bolt", "petal"] as const;
export const AVATAR_COLORS = ["coral", "teal", "amber", "blue", "violet", "green"] as const;
export type AvatarToken = `${(typeof AVATAR_SHAPES)[number]}-${(typeof AVATAR_COLORS)[number]}`;

export const MAX_UNIQUE_GAME_NAMES = NAME_ADJECTIVES.length * NAME_ANIMALS.length;

export function isCuratedGameName(name: string): boolean {
  const [adjective, animal, ...rest] = name.split(" ");
  return rest.length === 0 && NAME_ADJECTIVES.includes(adjective) && NAME_ANIMALS.includes(animal);
}

/** Draws one name not in `taken` (case-insensitive). */
export function drawGameName(taken: Iterable<string>, random: RandomSource): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (used.size >= MAX_UNIQUE_GAME_NAMES) throw new Error("No game names left.");
  // Random probing first, then a deterministic scan so this always terminates.
  for (let attempt = 0; attempt < 64; attempt++) {
    const name = `${NAME_ADJECTIVES[randomIndex(NAME_ADJECTIVES.length, random)]} ${
      NAME_ANIMALS[randomIndex(NAME_ANIMALS.length, random)]
    }`;
    if (!used.has(name.toLowerCase())) return name;
  }
  const start = randomIndex(MAX_UNIQUE_GAME_NAMES, random);
  for (let k = 0; k < MAX_UNIQUE_GAME_NAMES; k++) {
    const index = (start + k) % MAX_UNIQUE_GAME_NAMES;
    const name = `${NAME_ADJECTIVES[Math.floor(index / NAME_ANIMALS.length)]} ${
      NAME_ANIMALS[index % NAME_ANIMALS.length]
    }`;
    if (!used.has(name.toLowerCase())) return name;
  }
  throw new Error("No game names left.");
}

/**
 * Assigns fresh unique names to every participant (lobby re-roll). Each
 * participant gets a name different from their current one when possible.
 */
export function rerollGameNames(
  participants: readonly { id: string; gameName: string | null }[],
  random: RandomSource,
): Map<string, string> {
  const assigned = new Map<string, string>();
  const taken = new Set<string>();
  for (const participant of participants) {
    const avoid = participant.gameName ? [participant.gameName] : [];
    const name = drawGameName([...taken, ...avoid], random);
    taken.add(name);
    assigned.set(participant.id, name);
  }
  return assigned;
}

/** Picks an avatar token, preferring ones nobody in the session uses yet. */
export function drawAvatarToken(taken: Iterable<string>, random: RandomSource): AvatarToken {
  const used = new Set(taken);
  const all = AVATAR_SHAPES.flatMap((shape) =>
    AVATAR_COLORS.map((color) => `${shape}-${color}` as AvatarToken),
  );
  const free = all.filter((token) => !used.has(token));
  const pool = free.length ? free : all;
  return pool[randomIndex(pool.length, random)];
}

export function isAvatarToken(value: string): value is AvatarToken {
  const [shape, color, ...rest] = value.split("-");
  return (
    rest.length === 0 &&
    (AVATAR_SHAPES as readonly string[]).includes(shape) &&
    (AVATAR_COLORS as readonly string[]).includes(color)
  );
}
