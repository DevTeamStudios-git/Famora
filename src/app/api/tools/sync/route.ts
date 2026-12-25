import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessState } from "@/lib/auth/session";
import { RECORD_LIMITS } from "@/lib/tools/records";
import { syncToolRecords, ToolSyncError } from "@/server/tools/sync";

// A route rather than a server action: it also runs from pages that were
// opened offline, whose server actions may belong to an older deployment.
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  const access = await getAccessState();
  if (access.status !== "authorized")
    return json({ error: "Sign in to Famora." }, access.status === "denied" ? 403 : 401);
  // Two accounts in one browser: never mix the data of one into the other.
  if (request.headers.get("x-famora-user") !== access.user.id)
    return json({ error: "Sign in to Famora." }, 401);
  if (Number(request.headers.get("content-length") ?? 0) > RECORD_LIMITS.requestBytes)
    return json({ error: "This is too much at once." }, 413);
  try {
    return json(await syncToolRecords(access.user.id, await request.json()));
  } catch (error) {
    if (error instanceof ToolSyncError) return json({ error: error.message }, 409);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("[tools] sync failed");
    return json({ error: "Could not complete this request. Please try again." }, 500);
  }
}
