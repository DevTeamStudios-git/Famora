import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessState } from "@/lib/auth/session";
import { NOTE_LIMITS } from "@/lib/notes/records";
import { syncNotes } from "@/server/notes/sync";

// A route rather than a server action, like /api/tools/sync: it also runs from
// pages opened offline, whose server actions may belong to an older deployment.
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  const access = await getAccessState();
  if (access.status !== "authorized")
    return json({ error: "Sign in to Famora." }, access.status === "denied" ? 403 : 401);
  // Two accounts in one browser: never mix the notes of one into the other.
  if (request.headers.get("x-famora-user") !== access.user.id)
    return json({ error: "Sign in to Famora." }, 401);
  const tooMuch = () => json({ error: "This is too much at once." }, 413);
  if (Number(request.headers.get("content-length") ?? 0) > NOTE_LIMITS.requestBytes) return tooMuch();
  try {
    const body = await request.arrayBuffer();
    if (body.byteLength > NOTE_LIMITS.requestBytes) return tooMuch();
    return json(await syncNotes(JSON.parse(new TextDecoder().decode(body))));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("[notebook] sync failed");
    return json({ error: "Could not complete this request. Please try again." }, 500);
  }
}
