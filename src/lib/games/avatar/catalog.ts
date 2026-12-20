// Quizora avatar catalog: every option a player can pick, as data.
//
// This folder is pure TypeScript with no imports outside it, so the Android
// app can use an exact copy (scripts/shared-mobile.mjs writes
// mobile/src/avatar/). Adding a cosmetic means adding an entry here and its
// drawing in render.ts; validation, randomizing and the editors pick it up.
//
// Labels are English translation keys, marked with tKey() so the i18n
// scripts keep them in src/lib/i18n/messages.

/** Marks a string as a translation key without translating it here. */
export const tKey = <T extends string>(key: T): T => key;

export const AVATAR_VERSION = 1;

export type AvatarOption = {
  id: string;
  label: string;
  /** Reserved for future unlockable cosmetics; nothing is locked yet. */
  unlockable?: boolean;
};
export type ColorOption = AvatarOption & { hex: string };

export const BODIES = [
  { id: "classic", label: tKey("Classic") },
  { id: "slim", label: tKey("Slim") },
  { id: "sturdy", label: tKey("Sturdy") },
  { id: "buddy", label: tKey("Buddy creature") },
] as const satisfies readonly AvatarOption[];

export const HUMAN_SKINS = [
  { id: "porcelain", label: tKey("Porcelain"), hex: "#f8dcc4" },
  { id: "light", label: tKey("Light"), hex: "#efc6a0" },
  { id: "warm", label: tKey("Warm beige"), hex: "#e0aa7d" },
  { id: "golden", label: tKey("Golden"), hex: "#c98d5c" },
  { id: "tan", label: tKey("Tan"), hex: "#a86e43" },
  { id: "brown", label: tKey("Brown"), hex: "#8a5532" },
  { id: "deep", label: tKey("Deep brown"), hex: "#6a3e23" },
  { id: "ebony", label: tKey("Ebony"), hex: "#4a2a17" },
] as const satisfies readonly ColorOption[];

/** Only for the Buddy creature body. */
export const FANTASY_SKINS = [
  { id: "mint", label: tKey("Mint"), hex: "#9fd9b4" },
  { id: "lilac", label: tKey("Lilac"), hex: "#c6b4f0" },
  { id: "sky", label: tKey("Sky"), hex: "#9ccaf2" },
  { id: "peach", label: tKey("Peach"), hex: "#f7b09f" },
] as const satisfies readonly ColorOption[];

export const SKINS = [...HUMAN_SKINS, ...FANTASY_SKINS] as const;

export const HAIRS = [
  { id: "none", label: tKey("No hair") },
  { id: "short", label: tKey("Short") },
  { id: "buzz", label: tKey("Buzz cut") },
  { id: "sidepart", label: tKey("Side part") },
  { id: "spiky", label: tKey("Spiky") },
  { id: "curly", label: tKey("Curly") },
  { id: "afro", label: tKey("Afro") },
  { id: "bob", label: tKey("Bob") },
  { id: "long", label: tKey("Long") },
  { id: "ponytail", label: tKey("Ponytail") },
  { id: "buns", label: tKey("Space buns") },
] as const satisfies readonly AvatarOption[];

/** Hairstyles that stand too tall to fit under a cap, beanie or crown. */
export const TALL_HAIRS: readonly string[] = ["spiky", "afro", "buns"];

export const HAIR_COLORS = [
  { id: "black", label: tKey("Black"), hex: "#2b2523" },
  { id: "dark-brown", label: tKey("Dark brown"), hex: "#4a2f22" },
  { id: "brown", label: tKey("Brown"), hex: "#7a4a2c" },
  { id: "auburn", label: tKey("Auburn"), hex: "#a2432a" },
  { id: "ginger", label: tKey("Ginger"), hex: "#d4752f" },
  { id: "blonde", label: tKey("Blonde"), hex: "#e3b75c" },
  { id: "gray", label: tKey("Gray"), hex: "#a19d97" },
  { id: "white", label: tKey("White"), hex: "#ebe6de" },
  { id: "blue", label: tKey("Blue"), hex: "#4c7fd8" },
  { id: "pink", label: tKey("Pink"), hex: "#e47fab" },
] as const satisfies readonly ColorOption[];

export const HEADWEAR = [
  { id: "none", label: tKey("Nothing") },
  { id: "cap", label: tKey("Cap") },
  { id: "beanie", label: tKey("Beanie") },
  { id: "headband", label: tKey("Headband") },
  { id: "crown", label: tKey("Crown") },
] as const satisfies readonly AvatarOption[];

export const EYES = [
  { id: "round", label: tKey("Round") },
  { id: "sparkle", label: tKey("Sparkly") },
  { id: "happy", label: tKey("Happy") },
  { id: "wink", label: tKey("Wink") },
  { id: "sleepy", label: tKey("Sleepy") },
  { id: "dots", label: tKey("Dots") },
] as const satisfies readonly AvatarOption[];

export const MOUTHS = [
  { id: "smile", label: tKey("Smile") },
  { id: "grin", label: tKey("Grin") },
  { id: "laugh", label: tKey("Laugh") },
  { id: "open", label: tKey("Surprised") },
  { id: "tongue", label: tKey("Cheeky") },
  { id: "calm", label: tKey("Calm") },
] as const satisfies readonly AvatarOption[];

export const TOPS = [
  { id: "tshirt", label: tKey("T-shirt") },
  { id: "hoodie", label: tKey("Hoodie") },
  { id: "jacket", label: tKey("Jacket") },
  { id: "sweater", label: tKey("Sweater") },
] as const satisfies readonly AvatarOption[];

export const OUTFIT_COLORS = [
  { id: "blue", label: tKey("Blue"), hex: "#3f74d6" },
  { id: "red", label: tKey("Red"), hex: "#d8463c" },
  { id: "teal", label: tKey("Teal"), hex: "#2a9d92" },
  { id: "purple", label: tKey("Purple"), hex: "#8a68d6" },
  { id: "orange", label: tKey("Orange"), hex: "#ef922c" },
  { id: "green", label: tKey("Green"), hex: "#4c974a" },
  { id: "yellow", label: tKey("Yellow"), hex: "#efbd2e" },
  { id: "navy", label: tKey("Navy"), hex: "#28385f" },
  { id: "pink", label: tKey("Pink"), hex: "#e46d9c" },
  { id: "gray", label: tKey("Gray"), hex: "#878f9c" },
] as const satisfies readonly ColorOption[];

export const ACCESSORIES = [
  { id: "none", label: tKey("Nothing") },
  { id: "glasses", label: tKey("Glasses") },
  { id: "shades", label: tKey("Sunglasses") },
  { id: "headphones", label: tKey("Headphones") },
  { id: "badge", label: tKey("Star badge") },
] as const satisfies readonly AvatarOption[];

export type AvatarConfig = {
  v: typeof AVATAR_VERSION;
  body: (typeof BODIES)[number]["id"];
  skin: (typeof SKINS)[number]["id"];
  hair: (typeof HAIRS)[number]["id"];
  hairColor: (typeof HAIR_COLORS)[number]["id"];
  headwear: (typeof HEADWEAR)[number]["id"];
  eyes: (typeof EYES)[number]["id"];
  mouth: (typeof MOUTHS)[number]["id"];
  top: (typeof TOPS)[number]["id"];
  topColor: (typeof OUTFIT_COLORS)[number]["id"];
  accessory: (typeof ACCESSORIES)[number]["id"];
};
export type AvatarField = Exclude<keyof AvatarConfig, "v">;

/** The option list behind each field, in editor order. */
export const AVATAR_FIELDS: Record<AvatarField, readonly AvatarOption[]> = {
  body: BODIES,
  skin: SKINS,
  hair: HAIRS,
  hairColor: HAIR_COLORS,
  headwear: HEADWEAR,
  eyes: EYES,
  mouth: MOUTHS,
  top: TOPS,
  topColor: OUTFIT_COLORS,
  accessory: ACCESSORIES,
};

/** Editor categories (tabs) and the fields each one shows. */
export const AVATAR_CATEGORIES = [
  { id: "body", label: tKey("Body"), fields: ["body", "skin"] },
  { id: "hair", label: tKey("Hair"), fields: ["hair", "hairColor"] },
  { id: "headwear", label: tKey("Headwear"), fields: ["headwear"] },
  { id: "face", label: tKey("Face"), fields: ["eyes", "mouth"] },
  { id: "outfit", label: tKey("Outfit"), fields: ["top", "topColor"] },
  { id: "extras", label: tKey("Accessories"), fields: ["accessory"] },
] as const satisfies readonly { id: string; label: string; fields: readonly AvatarField[] }[];

export const FIELD_LABELS: Record<AvatarField, string> = {
  body: tKey("Body type"),
  skin: tKey("Skin tone"),
  hair: tKey("Hairstyle"),
  hairColor: tKey("Hair color"),
  headwear: tKey("Headwear"),
  eyes: tKey("Eyes"),
  mouth: tKey("Expression"),
  top: tKey("Top"),
  topColor: tKey("Outfit color"),
  accessory: tKey("Accessory"),
};

export const DEFAULT_AVATAR: AvatarConfig = {
  v: AVATAR_VERSION,
  body: "classic",
  skin: "light",
  hair: "short",
  hairColor: "brown",
  headwear: "none",
  eyes: "round",
  mouth: "smile",
  top: "hoodie",
  topColor: "blue",
  accessory: "none",
};
