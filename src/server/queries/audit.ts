import "server-only";
import { prisma } from "@/lib/prisma/client";
import { getT } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/types";

/**
 * Audit history for readers holding `audit.read` (callers must check it).
 *
 * Every administrative action is listed with its actor — including actions by
 * Hidden Admins and actions targeting them. Hiding those rows would let a
 * privileged account change access, roles and settings without the Family
 * Chiefs ever seeing it, which defeats the purpose of an audit log. Hidden
 * Admin masking still applies everywhere else in the family-facing UI.
 *
 * The Shared section is the exception: its moderation is always described as
 * "a family administrator", for every actor alike, here and in the app.
 */
export async function listAuditEntries(familyId: string, take = 100) {
  const t = await getT();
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
    actor: row.action.startsWith("shared.")
      ? t("A family administrator")
      : describeActor(row.actor?.user, row.actorRole, t),
  }));
}

function describeActor(
  user: { displayName: string | null; email: string } | undefined,
  role: string | null,
  t: Translator,
) {
  const name = user ? user.displayName || user.email : t("Removed member");
  return role === "HIDDEN_ADMIN"
    ? t("{name} (hidden administrator)", { name })
    : name;
}
