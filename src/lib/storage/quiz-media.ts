import "server-only";

import { prisma } from "@/lib/prisma/client";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const BUCKET = "families";
const PAGE = 1000;
const REMOVE_BATCH = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long an unused file is kept. Generous on purpose: someone may still
 * have an editor open with a picture they haven't saved yet.
 */
export const UNUSED_MEDIA_DAYS = 30;

/** Only names the upload actions produce are ever candidates for deletion. */
const UPLOADED_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]{3,4}$/;

/** Files in the family's quiz folder uploaded before `before`. */
async function oldUploads(familyId: string, before: Date): Promise<string[]> {
  const folder = `${familyId}/quizzes`;
  const storage = getSupabaseAdminClient().storage.from(BUCKET);
  const paths: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await storage.list(folder, {
      limit: PAGE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw error;
    for (const file of data)
      if (UPLOADED_NAME.test(file.name) && file.created_at && Date.parse(file.created_at) < before.getTime())
        paths.push(`${folder}/${file.name}`);
    if (data.length < PAGE) return paths;
  }
}

/**
 * Every quiz file the family still needs: quizzes (deleted ones included,
 * since deleting is reversible in the database) and the frozen copies that
 * games keep. Video paths live inside `content`, so it is searched as text.
 */
async function usedMedia(familyId: string): Promise<Set<string>> {
  const slide = { imagePath: true, content: true, options: { select: { imagePath: true } } } as const;
  const [quizzes, questions, played] = await Promise.all([
    prisma.quiz.findMany({ where: { familyId }, select: { coverImagePath: true } }),
    prisma.quizQuestion.findMany({ where: { quiz: { familyId } }, select: slide }),
    prisma.quizSessionQuestion.findMany({ where: { session: { familyId } }, select: slide }),
  ]);
  const text = JSON.stringify([quizzes, questions, played]);
  return new Set(text.match(new RegExp(`${familyId}/quizzes/[^"\\\\]+`, "g")) ?? []);
}

/**
 * Deletes quiz images and videos that nothing refers to any more. If the
 * files or their uses can't be read it throws before deleting anything.
 * Returns how many files were removed.
 */
export async function removeUnusedQuizMedia(
  familyId: string,
  before = new Date(Date.now() - UNUSED_MEDIA_DAYS * DAY_MS),
): Promise<number> {
  const candidates = await oldUploads(familyId, before);
  if (!candidates.length) return 0;
  const used = await usedMedia(familyId);
  const unused = candidates.filter((path) => !used.has(path));
  const storage = getSupabaseAdminClient().storage.from(BUCKET);
  for (let i = 0; i < unused.length; i += REMOVE_BATCH) {
    const { error } = await storage.remove(unused.slice(i, i + REMOVE_BATCH));
    if (error) throw error;
  }
  return unused.length;
}
