import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ flags: {} as Record<string, boolean>, permitted: true }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  getAccessState: async () => ({ status: "authorized", familyId: "f1", memberId: "m1", membership: {} }),
}));
vi.mock("@/lib/authorization/authorization", () => ({ hasPermission: () => m.permitted }));
vi.mock("@/lib/prisma/client", () => ({
  prisma: {
    familyFeature: {
      findUnique: async ({ where }: { where: { familyId_key: { key: string } } }) => {
        const key = where.familyId_key.key;
        return key in m.flags ? { enabled: m.flags[key] } : null;
      },
    },
  },
}));

import { GAMES_DISABLED, GAME_OFF, NO_PERMISSION, isGameEnabled, requireGameAccess } from "@/server/games/access";

describe("Playroom switches", () => {
  beforeEach(() => {
    m.flags = {};
    m.permitted = true;
  });

  it("counts a switch that was never saved as on", async () => {
    const access = await requireGameAccess("games.read");
    expect(await isGameEnabled(access, "CHESS")).toBe(true);
  });

  it("turns off Quizora without closing the hub or the other games", async () => {
    m.flags = { "games.quizora": false };
    await expect(requireGameAccess("games.play")).rejects.toThrow(GAME_OFF);
    await expect(requireGameAccess("games.read", null)).resolves.toMatchObject({ familyId: "f1" });
    await expect(requireGameAccess("games.play", "UNO")).resolves.toBeTruthy();
  });

  it("closes everything when the Playroom itself is off", async () => {
    m.flags = { games: false };
    for (const game of [null, "QUIZORA", "CHESS", "UNO"] as const)
      await expect(requireGameAccess("games.read", game)).rejects.toThrow(GAMES_DISABLED);
  });

  it("still asks for the permission", async () => {
    m.permitted = false;
    await expect(requireGameAccess("games.host", "CHESS")).rejects.toThrow(NO_PERMISSION);
  });
});
