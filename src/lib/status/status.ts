// Member status: the choices, what others see, and their names. Copied to the
// Android app by scripts/shared-mobile.mjs, so it imports nothing.

/** Marks a string for the translation scripts; screens translate it with t(). */
const tKey = (key: string) => key;

/** What a member picks. AUTOMATIC follows what their devices are doing. */
export const STATUS_MODES = ["AUTOMATIC", "AVAILABLE", "BUSY", "DND", "AWAY"] as const;
export type StatusMode = (typeof STATUS_MODES)[number];
export type StatusState = "ONLINE" | "OFFLINE" | Exclude<StatusMode, "AUTOMATIC">;

export const STATUS_MESSAGE_LIMIT = 80;
/** A device that stays silent this long is off. */
export const OFFLINE_AFTER_MS = 5 * 60_000;
/** Someone who has not touched Famora for this long is away. */
export const AWAY_AFTER_MS = 10 * 60_000;
/** How often an open app says it is there, and one in the background. */
export const BEAT_MS = 60_000;
export const BACKGROUND_BEAT_MS = 2 * 60_000;

/** "keep" leaves the time that was already set. */
export const CLEAR_CHOICES = ["30m", "1h", "4h", "today", "never", "keep"] as const;
export type ClearChoice = (typeof CLEAR_CHOICES)[number];

/** Offline members are left out instead of marked, so nobody can tell why. */
export type PublicStatus = {
  state: Exclude<StatusState, "OFFLINE">;
  emoji: string | null;
  message: string | null;
};
export type MyStatus = {
  mode: StatusMode;
  emoji: string | null;
  message: string | null;
  clearsAt: string | null;
  state: StatusState;
  /** False when others always see this member as offline. */
  shared: boolean;
  /** Only for a Hidden Admin who shares: the other ones see them. */
  hiddenAdmins?: true;
};
export type StatusSnapshot = { me: MyStatus; members: Record<string, PublicStatus> };
export type StatusChoice = {
  mode: StatusMode;
  emoji: string | null;
  message: string | null;
  clear: ClearChoice;
  /** The device's time zone, for "today". */
  timeZone?: string;
};

export type DeviceActivity = {
  heartbeatAt: Date | null;
  lastActiveAt: Date | null;
  foreground: boolean;
};

/** The first rule that matches wins. */
export function shownState(
  { mode, devices, sharing }: { mode: StatusMode; devices: DeviceActivity[]; sharing: boolean },
  now: number,
): StatusState {
  const on = devices.filter((d) => d.heartbeatAt && now - d.heartbeatAt.getTime() < OFFLINE_AFTER_MS);
  if (!sharing || !on.length) return "OFFLINE";
  if (mode !== "AUTOMATIC") return mode;
  const active = on.some(
    (d) => d.foreground && d.lastActiveAt && now - d.lastActiveAt.getTime() < AWAY_AFTER_MS,
  );
  return active ? "ONLINE" : "AWAY";
}

export const STATUS_LABELS: Record<StatusState | "AUTOMATIC", string> = {
  AUTOMATIC: tKey("Automatic"),
  ONLINE: tKey("Online"),
  AVAILABLE: tKey("Available"),
  BUSY: tKey("Busy"),
  DND: tKey("Do not disturb"),
  AWAY: tKey("Away"),
  OFFLINE: tKey("Offline"),
};
export const MODE_HINTS: Record<StatusMode, string> = {
  AUTOMATIC: tKey("Shows when you're online, away or offline"),
  AVAILABLE: tKey("You're happy to be contacted"),
  BUSY: tKey("You may take a while to answer"),
  DND: tKey("You don't want to be interrupted"),
  AWAY: tKey("You're not around right now"),
};
export const CLEAR_LABELS: Record<Exclude<ClearChoice, "keep">, string> = {
  "30m": tKey("After 30 minutes"),
  "1h": tKey("After 1 hour"),
  "4h": tKey("After 4 hours"),
  today: tKey("At the end of today"),
  never: tKey("Don't clear"),
};
export const STATUS_EMOJI = [
  "💬", "💻", "📚", "🎧", "🍽️", "😴", "🏃", "🚗",
  "🏠", "🎮", "🎉", "🤒", "🌴", "☕", "🛒", "❤️",
] as const;

/** One line: "Busy · 🎧 Studying". Takes the label already translated. */
export const statusLine = (label: string, status?: { emoji: string | null; message: string | null }) => {
  const note = [status?.emoji, status?.message].filter(Boolean).join(" ");
  return note ? `${label} · ${note}` : label;
};
