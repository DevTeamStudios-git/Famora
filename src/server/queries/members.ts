import "server-only";
import { prisma } from "@/lib/prisma/client";
import { getDisplayRole } from "@/lib/authorization/roles";
import { requireAccess } from "@/server/workspace-access";

/** Family directory visibility follows the existing database masking policy. */
export async function listFamilyMembers() {
  const access = await requireAccess("members.read");
  const members = await prisma.familyMember.findMany({
    where: {
      familyId: access.familyId,
      status: "ACTIVE",
      // Hidden-admin viewers may read these rows under the database policy.
      // Always excluding them also removes the viewer's own membership.
      ...(access.internalRole === "HIDDEN_ADMIN"
        ? {}
        : { internalRole: { not: "HIDDEN_ADMIN" as const } }),
    },
    select: {
      id: true,
      internalRole: true,
      user: { select: { displayName: true, avatarUrl: true, bio: true } },
    },
    orderBy: { joinedAt: "asc" },
  });
  return members.map(({ id, internalRole, user }) => ({
    id,
    displayRole: getDisplayRole(internalRole),
    user,
  }));
}
