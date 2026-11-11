import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/workspace-access", () => ({ requireAccess: mocks.access }));
vi.mock("@/lib/prisma/client", () => ({
  prisma: { familyMember: { findMany: mocks.findMany } },
}));

import { listFamilyMembers } from "./members";

const familyId = "00000000-0000-4000-8000-000000000001";
const hiddenMember = {
  id: "hidden-member",
  internalRole: "HIDDEN_ADMIN",
  user: { displayName: "Alex", avatarUrl: null, bio: "Family member" },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.access.mockResolvedValue({ familyId, internalRole: "HIDDEN_ADMIN" });
  mocks.findMany.mockResolvedValue([hiddenMember]);
});

describe("family member directory", () => {
  it("shows existing members to a hidden-admin viewer without revealing internal roles", async () => {
    const members = await listFamilyMembers();
    expect(mocks.access).toHaveBeenCalledWith("members.read");
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { familyId, status: "ACTIVE" },
      }),
    );
    expect(members).toEqual([
      {
        id: hiddenMember.id,
        displayRole: "MEMBER",
        user: hiddenMember.user,
      },
    ]);
    expect(JSON.stringify(members)).not.toContain("HIDDEN_ADMIN");
    expect(members[0]).not.toHaveProperty("internalRole");
  });

  it.each(["MEMBER", "FAMILY_CHIEF", "CO_FAMILY_CHIEF"])(
    "preserves hidden identity masking for a %s viewer",
    async (internalRole) => {
      mocks.access.mockResolvedValue({ familyId, internalRole });
      mocks.findMany.mockResolvedValue([]);
      await expect(listFamilyMembers()).resolves.toEqual([]);
      expect(mocks.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            familyId,
            status: "ACTIVE",
            internalRole: { not: "HIDDEN_ADMIN" },
          },
        }),
      );
    },
  );

  it("does not fetch family data when the member cannot read the directory", async () => {
    mocks.access.mockRejectedValue(
      new Error("You do not have permission to do this."),
    );
    await expect(listFamilyMembers()).rejects.toThrow("permission");
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
