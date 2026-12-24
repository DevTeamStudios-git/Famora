import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessState } from "@/lib/auth/session";
import { beat, forgetDevice } from "@/server/status";

// A route rather than a server action: actions run one at a time in the
// browser, and a beat must never hold up a message.
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function handle(request: NextRequest) {
  const access = await getAccessState();
  if (access.status !== "authorized") return json({ error: "Sign in to Famora." }, access.status === "denied" ? 403 : 401);
  try {
    const body = await request.json();
    if (request.method === "DELETE") {
      await forgetDevice(access, z.object({ install: z.string() }).parse(body).install);
      return json({ success: true });
    }
    return json(await beat(access, { ...body, platform: "web" }, request.headers.get("user-agent")));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("[status] beat failed");
    return json({ error: "Could not complete this request. Please try again." }, 500);
  }
}
export { handle as POST, handle as DELETE };
