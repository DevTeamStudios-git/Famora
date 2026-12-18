import { describe, expect, it } from "vitest";
import {
  JOIN_CODE_ALPHABET,
  formatJoinCode,
  generateJoinCode,
  isValidJoinCode,
  normalizeJoinCode,
  sanitizeJoinCodeInput,
} from "@/lib/games/codes";
import { joinCodeSchema } from "@/lib/validation/games";

describe("join codes", () => {
  it("never uses look-alike characters", () => {
    for (const ch of "01OIL") expect(JOIN_CODE_ALPHABET).not.toContain(ch);
  });

  it("generates six valid characters", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateJoinCode();
      expect(code).toHaveLength(6);
      expect(isValidJoinCode(code)).toBe(true);
    }
  });

  it("uses the injected random source", () => {
    expect(generateJoinCode(() => 0)).toBe("222222");
    expect(generateJoinCode((max) => max - 1)).toBe("ZZZZZZ");
  });

  it("validates format strictly", () => {
    expect(isValidJoinCode("7KQ9MP")).toBe(true);
    expect(isValidJoinCode("7kq9mp")).toBe(false);
    expect(isValidJoinCode("7KQ9M")).toBe(false);
    expect(isValidJoinCode("7KQ9MP2")).toBe(false);
    expect(isValidJoinCode("7KQ0MP")).toBe(false);
    expect(isValidJoinCode("OKQ9MP")).toBe(false);
    expect(isValidJoinCode("IKQ9MP")).toBe(false);
  });

  it("normalizes user input without guessing ambiguous characters", () => {
    expect(normalizeJoinCode(" 7kq-9mp ")).toBe("7KQ9MP");
    expect(sanitizeJoinCodeInput("7kq 0o9mpX")).toBe("7KQ9MP");
    expect(formatJoinCode("7KQ9MP")).toBe("7KQ 9MP");
  });

  it("parses codes through the Zod schema", () => {
    expect(joinCodeSchema.parse("7kq 9mp")).toBe("7KQ9MP");
    expect(joinCodeSchema.safeParse("12345").success).toBe(false);
    expect(joinCodeSchema.safeParse("ABCDEI").success).toBe(false);
  });
});
