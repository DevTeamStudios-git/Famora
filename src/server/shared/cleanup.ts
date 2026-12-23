import "server-only";

// Famora has no scheduled jobs, so the Shared section tidies up after itself
// when it is used: abandoned uploads after a day, and deleted posts and
// replaced files once their 30 days are over.

import { after } from "next/server";
import { prisma } from "@/lib/prisma/client";
import { removeSharedObjects } from "@/lib/storage/shared-files";
import { keepSince } from "@/server/shared/access";

const HOUR = 3_600_000;
/** Drafts can be posted for 20 hours and are removed after 24. */
export const DRAFT_USABLE_MS = 20 * HOUR;
const DRAFT_KEPT_MS = 24 * HOUR;
const BATCH = 50;

/** Files go first: if that fails, their rows stay and the next run retries. */
export async function cleanUpShared(familyId: string): Promise<void> {
  const drafts = await prisma.sharedDraft.findMany({
    where: { familyId, createdAt: { lt: new Date(Date.now() - DRAFT_KEPT_MS) } },
    select: { id: true, storagePath: true, finalPath: true, imagePath: true },
    take: BATCH,
  });
  if (drafts.length) {
    await removeSharedObjects(drafts.flatMap((d) => [d.storagePath, d.finalPath, d.imagePath]).filter((p) => p !== null));
    await prisma.sharedDraft.deleteMany({ where: { id: { in: drafts.map((d) => d.id) } } });
  }

  const blob = { select: { id: true, storagePath: true } } as const;
  // An hour's margin, so nothing is purged while someone restores it.
  const posts = await prisma.sharedPost.findMany({
    where: { familyId, deletedAt: { lt: new Date(keepSince().getTime() - HOUR) } },
    select: { id: true, blob, image: blob, versions: { select: { blob } } },
    take: BATCH,
  });
  if (posts.length) {
    const blobs = posts.flatMap((p) => [p.blob, p.image, ...p.versions.map((v) => v.blob)]).filter((b) => b !== null);
    await removeSharedObjects(blobs.map((b) => b.storagePath));
    await prisma.$transaction([
      prisma.sharedPost.deleteMany({ where: { id: { in: posts.map((p) => p.id) } } }),
      prisma.fileBlob.deleteMany({ where: { id: { in: blobs.map((b) => b.id) } } }),
    ]);
  }

  const versions = await prisma.sharedPostVersion.findMany({
    where: { post: { familyId }, expiresAt: { lt: new Date() } },
    select: { id: true, blob },
    take: BATCH,
  });
  if (versions.length) {
    await removeSharedObjects(versions.map((v) => v.blob.storagePath));
    await prisma.$transaction([
      prisma.sharedPostVersion.deleteMany({ where: { id: { in: versions.map((v) => v.id) } } }),
      prisma.fileBlob.deleteMany({ where: { id: { in: versions.map((v) => v.blob.id) } } }),
    ]);
  }
}

const lastRun = new Map<string, number>();

/** Cleans up once the response is sent, at most hourly per family and server. */
export function tidyShared(familyId: string): void {
  if (Date.now() - (lastRun.get(familyId) ?? 0) < HOUR) return;
  lastRun.set(familyId, Date.now());
  after(() => cleanUpShared(familyId).catch((error) => console.error("[shared] cleanup failed", error)));
}
