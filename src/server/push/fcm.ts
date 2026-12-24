import "server-only";
import { JWT } from "google-auth-library";
import { z } from "zod";

// Hands one message to Firebase Cloud Messaging, which brings it to a phone.

const accountSchema = z.object({
  project_id: z.string().min(1),
  client_email: z.string().min(1),
  private_key: z.string().min(1),
});
type Account = z.infer<typeof accountSchema>;
let known: { raw: string; account: Account | null; client: JWT | null } | undefined;

function setup() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim() ?? "";
  if (known?.raw === raw) return known;
  let account: Account | null = null;
  if (raw)
    try {
      account = accountSchema.parse(JSON.parse(raw));
    } catch {
      // Never the value itself: it is a secret.
      console.error("[push] FIREBASE_SERVICE_ACCOUNT is not a valid service account");
    }
  const client = account
    ? new JWT({
        email: account.client_email,
        key: account.private_key,
        scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
      })
    : null;
  return (known = { raw, account, client });
}

/** Without a service account nothing is queued, and the settings say nothing of phones. */
export const pushReady = () => setup().account !== null;

export type PushResult = "sent" | "dead" | "retry";

/**
 * Data only: the app decides what to show, so a phone where someone signed out
 * stays dark. `dead` means this address will never work again.
 */
export async function sendToPhone(token: string, data: Record<string, string>, urgent: boolean): Promise<PushResult> {
  const { account, client } = setup();
  if (!account || !client) return "retry";
  try {
    const access = await client.getAccessToken();
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token, data, android: { priority: urgent ? "HIGH" : "NORMAL", ttl: "86400s" } } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return "sent";
    const answer = (await response.json().catch(() => null)) as {
      error?: { status?: string; details?: { errorCode?: string; fieldViolations?: { field?: string }[] }[] };
    } | null;
    const details = answer?.error?.details ?? [];
    const code = details.find((detail) => detail.errorCode)?.errorCode ?? answer?.error?.status;
    if (code === "UNREGISTERED" || code === "SENDER_ID_MISMATCH") return "dead";
    if (code === "INVALID_ARGUMENT" && details.some((detail) => detail.fieldViolations?.some((entry) => entry.field === "message.token")))
      return "dead";
    console.error(`[push] Firebase answered ${response.status} ${code ?? ""}`);
    return "retry";
  } catch {
    console.error("[push] Firebase could not be reached");
    return "retry";
  }
}
