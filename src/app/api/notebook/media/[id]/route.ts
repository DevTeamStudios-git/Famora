import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessState } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { LOCK_HEADER, MEDIA_LIMITS, MEDIA_TYPES, mediaTypeOf } from "@/lib/notes/media-rules";
import { mediaLockSchema } from "@/lib/notes/seal";
import { Refusal, findPage, lockPage, openNotebooks } from "@/server/notes/sync";

// The pictures in notes. They are small, belong to one note, disappear with it
// and are encrypted by the browser when the note is locked.
export const dynamic = "force-dynamic";
const say = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
const GONE = "This picture is no longer available.";

async function opened(request: NextRequest) {
  const access = await getAccessState();
  if (access.status !== "authorized" || request.headers.get("x-famora-user") !== access.user.id) return null;
  return openNotebooks();
}
type Place = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Place) {
  const access = await opened(request);
  if (!access) return say("Sign in to Famora.", 401);
  const id = z.uuid().safeParse((await params).id).data;
  const media = id && (await prisma.notebookMedia.findUnique({ where: { id } }));
  if (!media) return say(GONE, 404);
  try { await findPage(prisma, media.pageId, access); } catch (error) { if (error instanceof Refusal) return say(GONE, 404); throw error; }
  return new NextResponse(new Uint8Array(media.bytes), {
    headers: {
      "Content-Type": media.lock ? "application/octet-stream" : media.mime, "X-Famora-Type": media.mime,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cache-Control": "private, no-store",
      ...(media.lock ? { [LOCK_HEADER]: JSON.stringify(media.lock) } : {}),
    },
  });
}

export async function PUT(request: NextRequest, { params }: Place) {
  const access = await opened(request);
  if (!access) return say("Sign in to Famora.", 401);
  const TOO_LARGE = "This picture is too large.";
  // Encryption adds a few bytes.
  const limit = MEDIA_LIMITS.bytes + 1024;
  if (Number(request.headers.get("content-length") ?? 0) > limit) return say(TOO_LARGE, 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > limit) return say(TOO_LARGE, 413);
  const given = z.object({ id: z.uuid(), pageId: z.uuid(), mime: z.enum(MEDIA_TYPES) }).safeParse({ id: (await params).id, pageId: request.nextUrl.searchParams.get("note"), mime: request.headers.get("content-type") });
  let lock: z.infer<typeof mediaLockSchema> | null = null;
  try {
    const header = request.headers.get(LOCK_HEADER);
    if (header) lock = mediaLockSchema.parse(JSON.parse(header));
  } catch { return say("Invalid request.", 400); }
  if (!given.success || !bytes.length || (!lock && mediaTypeOf(bytes) !== given.data.mime)) return say("This is not a picture Famora can use.", 400);
  const { id, pageId, mime } = given.data;
  try {
    return await prisma.$transaction(async (tx) => {
      await lockPage(tx, pageId);
      const { page, access: member, may } = await findPage(tx, pageId, access);
      if (!may.canEdit) throw new Refusal("denied", "You cannot change this note.");
      const known = await tx.notebookMedia.findUnique({ where: { id }, select: { pageId: true, lock: true } });
      if (known && known.pageId !== pageId) throw new Refusal("denied", "You cannot change this note.");
      const data = { mime, size: bytes.byteLength, bytes, lock: lock ?? Prisma.DbNull };
      if (known) {
        // A picture never changes, except when its note gets locked or unlocked by its owner.
        if (Boolean(known.lock) !== Boolean(lock)) {
          if (may.role !== "owner") throw new Refusal("denied", "Only the owner can lock or unlock this note.");
          await tx.notebookMedia.update({ where: { id }, data });
        }
        return NextResponse.json({ ok: true });
      }
      if (page.sealed && !lock) throw new Refusal("invalid", "This note was locked. Add the picture again.");
      const { _sum } = await tx.notebookMedia.aggregate({ where: { page: { notebookId: page.notebookId } }, _sum: { size: true } });
      if ((_sum.size ?? 0) + bytes.byteLength > MEDIA_LIMITS.perNotebook) throw new Refusal("invalid", "This notebook has no room for more pictures.");
      await tx.notebookMedia.create({ data: { id, pageId, createdByMemberId: member.memberId, ...data } });
      return NextResponse.json({ ok: true });
    }, { timeout: 20_000 });
  } catch (error) {
    if (error instanceof Refusal) return say(error.message, error.reason === "gone" ? 404 : error.reason === "denied" ? 403 : 409);
    throw error;
  }
}
