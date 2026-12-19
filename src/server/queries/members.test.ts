import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  findMembers: vi.fn(),
  findWhitelist: vi.fn(),
  findUsers: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/workspace-access", () => ({ requireAccess: mocks.access }));
vi.mock("@/lib/prisma/client", () => ({
  prisma: {
    familyMember: { findMany: mocks.findMembers },
    familyWhitelistEntry: { findMany: mocks.findWhitelist },
    user: { findMany: mocks.findUsers },
  },
}));

import { listFamilyMembers, maskEmail } from "./members";

const familyId = "00000000-0000-4000-8000-000000000001";
const hiddenMember = {
  id: "hidden-member",
  internalRole: "HIDDEN_ADMIN",
  user: { displayName: "Alex", avatarUrl: null, bio: "Family member" },
};
const viewer = (internalRole: string) => ({
  familyId,
  internalRole,
  membership: { internalRole, grants: {}, membershipActive: true },
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.access.mockResolvedValue(viewer("HIDDEN_ADMIN"));
  mocks.findMembers.mockResolvedValue([hiddenMember]);
  mocks.findWhitelist.mockResolvedValue([]);
  mocks.findUsers.mockResolvedValue([]);
});

describe("family member directory", () => {
  it("shows existing members to a hidden-admin viewer without revealing internal roles", async () => {
    const members = await listFamilyMembers();
    expect(mocks.access).toHaveBeenCalledWith("members.read");
    expect(mocks.findMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { familyId, status: "ACTIVE" },
      }),
    );
    expect(members).toEqual([
      {
        id: hiddenMember.id,
        displayRole: "MEMBER",
        invited: false,
        user: hiddenMember.user,
      },
    ]);
    expect(JSON.stringify(members)).not.toContain("HIDDEN_ADMIN");
    expect(members[0]).not.toHaveProperty("internalRole");
  });

  it.each(["MEMBER", "FAMILY_CHIEF", "CO_FAMILY_CHIEF"])(
    "preserves hidden identity masking for a %s viewer",
    async (internalRole) => {
      mocks.access.mockResolvedValue(viewer(internalRole));
      mocks.findMembers.mockResolvedValue([]);
      await expect(listFamilyMembers()).resolves.toEqual([]);
      const hiddenFilter = {
        familyId,
        status: "ACTIVE",
        internalRole: { not: "HIDDEN_ADMIN" },
      };
      expect(mocks.findMembers).toHaveBeenCalledWith(
        expect.objectContaining({ where: hiddenFilter }),
      );
      expect(mocks.findWhitelist).toHaveBeenCalledWith(
        expect.objectContaining({ where: hiddenFilter }),
      );
    },
  );

  it("lists whitelisted people who have not signed in as invited", async () => {
    mocks.findWhitelist.mockResolvedValue([
      { id: "w1", email: "joined@gmail.com", internalRole: "MEMBER" },
      { id: "w2", email: "esther@gmail.com", internalRole: "CO_FAMILY_CHIEF" },
    ]);
    mocks.findUsers.mockResolvedValue([{ email: "joined@gmail.com" }]);
    const members = await listFamilyMembers();
    expect(mocks.findUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          email: { in: ["joined@gmail.com", "esther@gmail.com"] },
          memberships: { some: { familyId } },
        },
      }),
    );
    expect(members.filter((m) => m.invited)).toEqual([
      {
        id: "invite-w2",
        displayRole: "CO_FAMILY_CHIEF",
        invited: true,
        user: { displayName: "esther@gmail.com", avatarUrl: null, bio: null },
      },
    ]);
  });

  it("masks invited emails for viewers who cannot read the whitelist", async () => {
    mocks.access.mockResolvedValue(viewer("MEMBER"));
    mocks.findMembers.mockResolvedValue([]);
    mocks.findWhitelist.mockResolvedValue([
      { id: "w2", email: "esther@gmail.com", internalRole: "MEMBER" },
    ]);
    const [invite] = await listFamilyMembers();
    expect(invite.user.displayName).toBe("es•••@gmail.com");
    expect(JSON.stringify(invite)).not.toContain("esther@");
  });

  it("does not fetch family data when the member cannot read the directory", async () => {
    mocks.access.mockRejectedValue(
      new Error("You do not have permission to do this."),
    );
    await expect(listFamilyMembers()).rejects.toThrow("permission");
    expect(mocks.findMembers).not.toHaveBeenCalled();
    expect(mocks.findWhitelist).not.toHaveBeenCalled();
  });
});

describe("maskEmail", () => {
  it("keeps only the first two characters and the domain", () => {
    expect(maskEmail("esther@gmail.com")).toBe("es•••@gmail.com");
    expect(maskEmail("a@x.org")).toBe("a•••@x.org");
    expect(maskEmail("not-an-email")).toBe("•••");
  });
});
