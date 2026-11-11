import "server-only";
import { prisma } from "@/lib/prisma/client";

/**
 * Audit history for readers holding `audit.read` (callers must check it).
 *
 * Every administrative action is listed with its actor — including actions by
 * Hidden Admins and actions targeting them. Hiding those rows would let a
 * privileged account change access, roles and settings without the Family
 * Chiefs ever seeing it, which defeats the purpose of an audit log. Hidden
 * Admin masking still applies everywhere else in the family-facing UI.
 */
export async function listAuditEntries(familyId: string, take = 100) {
  const rows = await prisma.auditLog.findMany({
    where: { familyId },
    select: {
      id: true,
      action: true,
      result: true,
      createdAt: true,
      actorRole: true,
      actor: {
        select: { user: { select: { displayName: true, email: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
    take,
  });
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    result: row.result,
    createdAt: row.createdAt,
    actor: describeActor(row.actor?.user, row.actorRole),
  }));
}

function describeActor(
  user: { displayName: string | null; email: string } | undefined,
  role: string | null,
) {
  const name = user ? user.displayName || user.email : "Removed member";
  return role === "HIDDEN_ADMIN" ? `${name} (hidden administrator)` : name;
}
