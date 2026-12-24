import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getAccessState } from "@/lib/auth/session";
import { hasPermission } from "@/lib/authorization/authorization";
import { liveNotifications, readNotifications } from "@/server/notification-settings";

// A route rather than a server action, like /api/status: reading the badge
// must never wait for, or hold up, a message being sent.
export const dynamic = "force-dynamic";
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function handle(request: NextRequest) {
  const access = await getAccessState();
  if (access.status !== "authorized") return json({ error: "Sign in to Famora." }, access.status === "denied" ? 403 : 401);
  if (!hasPermission(access.membership, "notifications.read")) return json({ unread: 0, latest: [] });
  try {
    return json(request.method === "POST" ? await readNotifications(access, await request.json()) : await liveNotifications(access));
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: "Invalid request." }, 400);
    console.error("[notifications] request failed");
    return json({ error: "Could not complete this request. Please try again." }, 500);
  }
}
export { handle as GET, handle as POST };
