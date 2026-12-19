import "server-only";
import { prisma } from "@/lib/prisma/client";
import { getDisplayRole, type DisplayRole } from "@/lib/authorization/roles";
import { hasPermission } from "@/lib/authorization/authorization";
import { requireAccess } from "@/server/workspace-access";

export type FamilyDirectoryEntry = {
  id: string;
  displayRole: DisplayRole;
  /** True for whitelisted people who have not signed in to Famora yet. */
  invited: boolean;
  user: { displayName: string; avatarUrl: string | null; bio: string | null };
};

/**
 * Masks an email for viewers who cannot read the whitelist, e.g.
 * "esther@gmail.com" -> "es•••@gmail.com".
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${email.slice(0, Math.min(2, at))}•••${email.slice(at)}`;
}

/**
 * Family directory: active members, followed by whitelisted people who have
 * not signed in yet (shown as invited). Visibility follows the existing
 * database masking policy — Hidden Admins (members or invites) are only listed
 * for Hidden Admin viewers, and always projected to the public display role.
 */
export async function listFamilyMembers(): Promise<FamilyDirectoryEntry[]> {
  const access = await requireAccess("members.read");
  const showHidden = access.internalRole === "HIDDEN_ADMIN";
  const roleFilter = showHidden
    ? {}
    : { internalRole: { not: "HIDDEN_ADMIN" as const } };

  const [members, whitelist] = await Promise.all([
    prisma.familyMember.findMany({
      where: { familyId: access.familyId, status: "ACTIVE", ...roleFilter },
      select: {
        id: true,
        internalRole: true,
        user: { select: { displayName: true, avatarUrl: true, bio: true } },
      },
      orderBy: { joinedAt: "asc" },
    }),
    prisma.familyWhitelistEntry.findMany({
      where: { familyId: access.familyId, status: "ACTIVE", ...roleFilter },
      select: { id: true, email: true, internalRole: true },
      orderBy: { addedAt: "asc" },
    }),
  ]);

  // Anyone who already has a membership row (any status) is not "invited":
  // disabled members must not reappear here as pending invitations.
  const joined = whitelist.length
    ? await prisma.user.findMany({
        where: {
          email: { in: whitelist.map((entry) => entry.email) },
          memberships: { some: { familyId: access.familyId } },
        },
        select: { email: true },
      })
    : [];
  const joinedEmails = new Set(joined.map((u) => u.email.toLowerCase()));
  const canSeeEmails = hasPermission(access.membership, "whitelist.read");

  return [
    ...members.map(({ id, internalRole, user }) => ({
      id,
      displayRole: getDisplayRole(internalRole),
      invited: false,
      user,
    })),
    ...whitelist
      .filter((entry) => !joinedEmails.has(entry.email.toLowerCase()))
      .map((entry) => ({
        id: `invite-${entry.id}`,
        displayRole: getDisplayRole(entry.internalRole),
        invited: true,
        user: {
          displayName: canSeeEmails ? entry.email : maskEmail(entry.email),
          avatarUrl: null,
          bio: null,
        },
      })),
  ];
}
