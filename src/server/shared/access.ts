import "server-only";

// Central guard for the Shared section. Every query and action starts here:
// active membership, the `shared` feature flag and a permission. Which posts
// someone may see is decided by visiblePosts() and nowhere else.

import { redirect } from "next/navigation";
import { ZodError } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { getAccessState, type AccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import type { PermissionKey } from "@/lib/authorization/permissions";
import { prisma } from "@/lib/prisma/client";
import { FEATURE_KEYS } from "@/lib/realtime/registry";
import { KEEP_DAYS } from "@/lib/shared/config";

export type SharedAccess = Extract<AccessState, { status: "authorized" }>;
export type SharedResult<T = void> = { ok: true; data: T } | { ok: false; error: string };

/** An expected failure with a message meant for the member. */
export class SharedError extends Error {}

export const NOT_FOUND = "This post isn't available.";
export const NOT_ALLOWED = "You don't have permission to do this.";
export const SHARED_DISABLED = "This section is turned off for your family.";

export type SharedPermission = Extract<PermissionKey, `shared.${string}`>;

/** The caller's access, or null when they may not open the section. */
export async function sharedAccessOrNull(): Promise<SharedAccess | null> {
  const access = await getAccessState();
  if (access.status !== "authorized" || !hasPermission(access.membership, "shared.read")) return null;
  return (await sharedEnabled(access.familyId)) ? access : null;
}

async function sharedEnabled(familyId: string): Promise<boolean> {
  const flag = await prisma.familyFeature.findUnique({
    where: { familyId_key: { familyId, key: FEATURE_KEYS.SHARED } },
    select: { enabled: true },
  });
  return flag?.enabled !== false;
}

/** Reading is always required: nobody acts on posts they may not see. */
export async function requireShared(...permissions: SharedPermission[]): Promise<SharedAccess> {
  const access = await getAccessState();
  if (access.status !== "authorized") redirect(access.status === "unauthenticated" ? "/login" : "/access-denied");
  if (!(await sharedEnabled(access.familyId))) throw new SharedError(SHARED_DISABLED);
  for (const permission of ["shared.read", ...permissions] as const)
    if (!hasPermission(access.membership, permission)) throw new SharedError(NOT_ALLOWED);
  return access;
}

/** Posts this member is in the audience of. Being a chief changes nothing. */
export function visiblePosts(access: SharedAccess): Prisma.SharedPostWhereInput {
  return {
    familyId: access.familyId,
    OR: [
      { audience: "FAMILY" },
      { authorMemberId: access.memberId },
      { members: { some: { memberId: access.memberId } } },
    ],
  };
}

/** Deleted posts before this moment are gone for everyone. */
export const keepSince = () => new Date(Date.now() - KEEP_DAYS * 86_400_000);

/**
 * Deleted posts this member may restore: with shared.delete_any, any post
 * they can see; otherwise only their own that they removed themselves.
 */
export function restorablePosts(access: SharedAccess): Prisma.SharedPostWhereInput {
  return {
    AND: [
      visiblePosts(access),
      { deletedAt: { gt: keepSince() } },
      hasPermission(access.membership, "shared.delete_any")
        ? {}
        : { authorMemberId: access.memberId, moderated: false },
    ],
  };
}

export async function runShared<T>(
  body: () => Promise<T>,
  fallback = "Something went wrong. Please try again.",
): Promise<SharedResult<T>> {
  try {
    return { ok: true, data: await body() };
  } catch (error) {
    if (error instanceof SharedError) return { ok: false, error: error.message };
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    if (error instanceof ZodError) return { ok: false, error: error.issues[0]?.message ?? "Check what you entered." };
    console.error("[shared]", error);
    return { ok: false, error: fallback };
  }
}
