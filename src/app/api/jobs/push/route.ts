import { createHash, timingSafeEqual } from "node:crypto";
import { deliverPushes } from "@/server/push/deliver";

// The database calls this every minute while something waits in the outbox, for
// what could not be sent right after the event.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (text: string) => createHash("sha256").update(text).digest();

export async function POST(request: Request) {
  const secret = process.env.FAMORA_CRON_SECRET?.trim();
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) return new Response(null, { status: 404 });
  await deliverPushes();
  return new Response(null, { status: 204 });
}
