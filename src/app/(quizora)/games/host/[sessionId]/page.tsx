import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { HostScreen } from "@/components/games/live/host-screen";
import { PlayroomUnavailable } from "@/components/games/playroom-unavailable";
import { getSessionView } from "@/server/queries/games";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Host · Quizora") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The deployment's own origin, for the join link and QR code. */
async function requestOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function HostPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  if (!UUID.test(sessionId)) notFound();
  const result = await getSessionView(sessionId);
  if (!result.ok) return <PlayroomUnavailable message={result.error} />;
  const view = result.data;
  if (view.state === "COMPLETED" || view.state === "CANCELLED") redirect(`/games/results/${sessionId}`);
  if (view.role !== "HOST") redirect(`/games/play/${sessionId}`);
  return <HostScreen initial={view} origin={await requestOrigin()} />;
}
