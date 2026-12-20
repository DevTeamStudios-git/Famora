// Avatar configuration rules: what a valid avatar is, which combinations
// clash, and how to make a random one. The server runs validateAvatar on
// everything a client sends; the editors run the same code for feedback.

import {
  ACCESSORIES,
  AVATAR_FIELDS,
  AVATAR_VERSION,
  BODIES,
  DEFAULT_AVATAR,
  EYES,
  FANTASY_SKINS,
  HAIR_COLORS,
  HAIRS,
  HEADWEAR,
  HUMAN_SKINS,
  MOUTHS,
  OUTFIT_COLORS,
  TALL_HAIRS,
  TOPS,
  tKey,
  type AvatarConfig,
  type AvatarField,
} from "./catalog";

export type AvatarIssue = { field: AvatarField | "v"; message: string };

const FIELDS = Object.keys(AVATAR_FIELDS) as AvatarField[];
const isFantasySkin = (skin: string) => FANTASY_SKINS.some((s) => s.id === skin);

/** Pairs that can't be drawn together, as messages for the player. */
function clashes(c: AvatarConfig): AvatarIssue[] {
  const issues: AvatarIssue[] = [];
  if (isFantasySkin(c.skin) && c.body !== "buddy")
    issues.push({ field: "skin", message: tKey("Fantasy colors are for the Buddy creature only.") });
  if (TALL_HAIRS.includes(c.hair) && ["cap", "beanie", "crown"].includes(c.headwear))
    issues.push({ field: "headwear", message: tKey("That hairstyle is too tall for this headwear.") });
  if (c.headwear === "crown" && c.accessory === "headphones")
    issues.push({ field: "accessory", message: tKey("Headphones don't fit over a crown.") });
  return issues;
}

/**
 * Every problem with a submitted avatar: wrong shape, unknown or extra keys,
 * unknown option IDs, or options that clash. Empty means valid.
 */
export function validateAvatar(value: unknown): AvatarIssue[] {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return [{ field: "v", message: tKey("This avatar could not be read.") }];
  const record = value as Record<string, unknown>;
  if (record.v !== AVATAR_VERSION) return [{ field: "v", message: tKey("This avatar could not be read.") }];
  const extra = Object.keys(record).filter((key) => key !== "v" && !FIELDS.includes(key as AvatarField));
  if (extra.length) return [{ field: "v", message: tKey("This avatar could not be read.") }];
  const issues: AvatarIssue[] = [];
  for (const field of FIELDS) {
    const id = record[field];
    if (typeof id !== "string" || !AVATAR_FIELDS[field].some((option) => option.id === id))
      issues.push({ field, message: tKey("Choose one of the available options.") });
  }
  return issues.length ? issues : clashes(record as AvatarConfig);
}

export function isValidAvatar(value: unknown): value is AvatarConfig {
  return validateAvatar(value).length === 0;
}

/** The avatar in stored data, or null when it isn't a valid one. */
export function parseAvatar(value: unknown): AvatarConfig | null {
  return isValidAvatar(value) ? { ...(value as AvatarConfig) } : null;
}

/**
 * Applies one choice and repairs what it breaks, the way a person would
 * expect: picking a tall hairstyle takes off a cap, picking a human body
 * swaps a fantasy color for a skin tone, and so on.
 */
export function withChoice(config: AvatarConfig, field: AvatarField, id: string): AvatarConfig {
  const next = { ...config, [field]: id } as AvatarConfig;
  if (isFantasySkin(next.skin) && next.body !== "buddy")
    next.skin = field === "skin" ? next.skin : DEFAULT_AVATAR.skin;
  if (field === "skin" && isFantasySkin(id)) next.body = "buddy";
  if (TALL_HAIRS.includes(next.hair) && ["cap", "beanie", "crown"].includes(next.headwear)) {
    if (field === "headwear") next.hair = "short";
    else next.headwear = "none";
  }
  if (next.headwear === "crown" && next.accessory === "headphones") {
    if (field === "accessory") next.headwear = "none";
    else next.accessory = "none";
  }
  return next;
}

/** A uniform random number in [0, 1); pass a seeded one in tests. */
export type AvatarRandom = () => number;

const pick = <T extends { id: string }>(options: readonly T[], random: AvatarRandom): T["id"] =>
  options[Math.min(options.length - 1, Math.floor(random() * options.length))].id;

/**
 * A random avatar that is always valid. Choices are drawn in dependency
 * order and only from options compatible with what was already drawn.
 */
export function randomAvatar(random: AvatarRandom = Math.random): AvatarConfig {
  const body = pick(BODIES, random);
  // The Buddy creature gets a fantasy color half of the time.
  const skin = body === "buddy" && random() < 0.5 ? pick(FANTASY_SKINS, random) : pick(HUMAN_SKINS, random);
  const hair = pick(HAIRS, random);
  const headwear = pick(
    random() < 0.55 ? [HEADWEAR[0]] : HEADWEAR.filter((h) => !(TALL_HAIRS.includes(hair) && h.id !== "headband" && h.id !== "none")),
    random,
  );
  const accessory = pick(
    random() < 0.5 ? [ACCESSORIES[0]] : ACCESSORIES.filter((a) => !(headwear === "crown" && a.id === "headphones")),
    random,
  );
  const config: AvatarConfig = {
    v: AVATAR_VERSION,
    body,
    skin,
    hair,
    hairColor: pick(HAIR_COLORS, random),
    headwear,
    eyes: pick(EYES, random),
    mouth: pick(MOUTHS, random),
    top: pick(TOPS, random),
    topColor: pick(OUTFIT_COLORS, random),
    accessory,
  };
  // Defensive: the draws above can't clash, but never return an invalid one.
  return isValidAvatar(config) ? config : { ...DEFAULT_AVATAR };
}

export function sameAvatar(a: AvatarConfig | null | undefined, b: AvatarConfig | null | undefined): boolean {
  if (!a || !b) return a === b;
  return FIELDS.every((field) => a[field] === b[field]);
}
