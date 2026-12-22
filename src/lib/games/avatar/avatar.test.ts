import { describe, expect, it } from "vitest";

import { createSeededRandom } from "@/lib/games/random";
import {
  AVATAR_FIELDS,
  DEFAULT_AVATAR,
  avatarLayers,
  isValidAvatar,
  parseAvatar,
  randomAvatar,
  sameAvatar,
  validateAvatar,
  withChoice,
  type AvatarConfig,
  type AvatarField,
} from "@/lib/games/avatar";

describe("avatar validation", () => {
  it("accepts the default avatar", () => {
    expect(validateAvatar(DEFAULT_AVATAR)).toEqual([]);
  });

  it("rejects unknown option IDs, missing fields, extra keys and other versions", () => {
    expect(validateAvatar({ ...DEFAULT_AVATAR, hair: "mohawk" })).toEqual([
      { field: "hair", message: "Choose one of the available options." },
    ]);
    const missing: Record<string, unknown> = { ...DEFAULT_AVATAR };
    delete missing.eyes;
    expect(validateAvatar(missing)[0].field).toBe("eyes");
    expect(isValidAvatar({ ...DEFAULT_AVATAR, url: "https://example.com/a.png" })).toBe(false);
    expect(isValidAvatar({ ...DEFAULT_AVATAR, v: 2 })).toBe(false);
    expect(isValidAvatar(null)).toBe(false);
    expect(isValidAvatar("classic")).toBe(false);
    expect(isValidAvatar([DEFAULT_AVATAR])).toBe(false);
  });

  it("rejects clashing combinations", () => {
    expect(validateAvatar({ ...DEFAULT_AVATAR, skin: "mint" })[0].field).toBe("skin");
    expect(isValidAvatar({ ...DEFAULT_AVATAR, body: "buddy", skin: "mint" })).toBe(true);
    expect(validateAvatar({ ...DEFAULT_AVATAR, hair: "afro", headwear: "cap" })[0].field).toBe("headwear");
    expect(isValidAvatar({ ...DEFAULT_AVATAR, hair: "afro", headwear: "headband" })).toBe(true);
    expect(validateAvatar({ ...DEFAULT_AVATAR, headwear: "crown", accessory: "headphones" })[0].field).toBe(
      "accessory",
    );
  });

  it("parses stored data back into an avatar, or null", () => {
    expect(parseAvatar(JSON.parse(JSON.stringify(DEFAULT_AVATAR)))).toEqual(DEFAULT_AVATAR);
    expect(parseAvatar({ hair: "short" })).toBeNull();
  });
});

describe("withChoice", () => {
  it("repairs what a choice breaks instead of producing an invalid avatar", () => {
    const afroCap = withChoice({ ...DEFAULT_AVATAR, hair: "afro" }, "headwear", "cap");
    expect(afroCap).toMatchObject({ headwear: "cap", hair: "short" });
    const capAfro = withChoice({ ...DEFAULT_AVATAR, headwear: "cap" }, "hair", "afro");
    expect(capAfro).toMatchObject({ hair: "afro", headwear: "none" });
    expect(withChoice(DEFAULT_AVATAR, "skin", "lilac")).toMatchObject({ skin: "lilac", body: "buddy" });
    const human = withChoice({ ...DEFAULT_AVATAR, body: "buddy", skin: "lilac" }, "body", "classic");
    expect(human.skin).toBe(DEFAULT_AVATAR.skin);
    expect(withChoice({ ...DEFAULT_AVATAR, headwear: "crown" }, "accessory", "headphones").headwear).toBe("none");
  });

  it("keeps every single choice from any valid avatar valid", () => {
    const random = createSeededRandom(3);
    for (let i = 0; i < 40; i++) {
      const start = randomAvatar(random);
      for (const field of Object.keys(AVATAR_FIELDS) as AvatarField[])
        for (const option of AVATAR_FIELDS[field])
          expect(isValidAvatar(withChoice(start, field, option.id))).toBe(true);
    }
  });
});

describe("randomAvatar", () => {
  it("only ever produces valid avatars, and uses every option", () => {
    const random = createSeededRandom(42);
    const seen = new Map<AvatarField, Set<string>>();
    for (let i = 0; i < 2000; i++) {
      const avatar = randomAvatar(random);
      expect(validateAvatar(avatar)).toEqual([]);
      for (const field of Object.keys(AVATAR_FIELDS) as AvatarField[]) {
        if (!seen.has(field)) seen.set(field, new Set());
        seen.get(field)!.add(avatar[field]);
      }
    }
    for (const field of Object.keys(AVATAR_FIELDS) as AvatarField[])
      expect([...seen.get(field)!].sort()).toEqual(AVATAR_FIELDS[field].map((o) => o.id).sort());
  });

  it("is reproducible with a seed and differs between draws", () => {
    const a = randomAvatar(createSeededRandom(9));
    const b = randomAvatar(createSeededRandom(9));
    expect(sameAvatar(a, b)).toBe(true);
    const random = createSeededRandom(9);
    const draws = Array.from({ length: 10 }, () => randomAvatar(random));
    expect(new Set(draws.map((d) => JSON.stringify(d))).size).toBeGreaterThan(5);
  });
});

describe("avatarLayers", () => {
  it("draws every valid combination with well-formed shapes", () => {
    const random = createSeededRandom(5);
    const problems: string[] = [];
    for (let i = 0; i < 300; i++) {
      const avatar: AvatarConfig = randomAvatar(random);
      for (const [variant, view] of [["full", "front"], ["bust", "front"], ["full", "turned"], ["bust", "turned"]] as const) {
        const shapes = avatarLayers(avatar, variant, view);
        if (shapes.length <= 10) problems.push("too few shapes");
        for (const shape of shapes) {
          const ok =
            !!(shape.fill || shape.stroke) &&
            [shape.fill, shape.stroke].every((color) => !color || /^#[0-9a-f]{6}$/.test(color)) &&
            Object.values(shape).every((value) => typeof value !== "number" || Number.isFinite(value)) &&
            (shape.kind !== "ellipse" || Math.min(shape.rx, shape.ry) > 0) &&
            (shape.kind !== "rect" || shape.width > 0) &&
            (shape.kind !== "path" || !/NaN|undefined/.test(shape.d));
          if (!ok) problems.push(`${variant} ${view}: ${JSON.stringify(shape)}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("turns the face to the side without changing the front view", () => {
    const front = avatarLayers(DEFAULT_AVATAR);
    expect(avatarLayers(DEFAULT_AVATAR, "full", "front")).toEqual(front);
    const turned = avatarLayers(DEFAULT_AVATAR, "full", "turned");
    const eyes = (shapes: typeof front) =>
      shapes.flatMap((s) => ((s.kind === "circle" || s.kind === "ellipse") && s.cy === 86 && s.fill === "#2b2523" ? [s.cx] : []));
    expect(eyes(front)).toEqual([84, 116]);
    const [far, near] = eyes(turned);
    expect(far).toBeLessThan(84);
    expect(near).toBeLessThan(116);
  });

  it("only draws the ground shadow on the full figure", () => {
    expect(avatarLayers(DEFAULT_AVATAR, "full").length).toBe(avatarLayers(DEFAULT_AVATAR, "bust").length + 1);
  });
});
