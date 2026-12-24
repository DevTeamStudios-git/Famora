// Notification settings: the categories, their names and the quiet hours rule.
// Copied to the Android app by scripts/shared-mobile.mjs, so it imports nothing.

/** Marks a string for the translation scripts; screens translate it with t(). */
const tKey = (key: string) => key;

/**
 * What a member can turn off, in the order the settings show it. Family chat
 * has levels instead (see ChatLevel), and security alerts can't be turned off.
 */
export const CATEGORIES = [
  "dms", "reactions", "events", "tasks", "announcements", "polls", "shared", "files", "games",
] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  dms: tKey("Direct messages"),
  reactions: tKey("Reactions to my messages"),
  events: tKey("New and changed events"),
  tasks: tKey("Tasks assigned to me"),
  announcements: tKey("Announcements"),
  polls: tKey("Polls"),
  shared: tKey("Shared posts"),
  files: tKey("Memories, files and notebook"),
  games: tKey("Games"),
};

/** Off on the phone until someone turns them on. Everything else starts on. */
export const PUSH_STARTS_OFF: readonly Category[] = ["reactions", "files"];

/** What a locked phone may show of a notification. */
export const LOCK_SCREENS = ["text", "sender", "none"] as const;
export type LockScreen = (typeof LOCK_SCREENS)[number];
export const LOCK_SCREEN_LABELS: Record<LockScreen, string> = {
  text: tKey("Sender and text"),
  sender: tKey("Sender only"),
  none: tKey("Only that there is something new"),
};

/** The groups Android lists in its own settings. */
export const PUSH_GROUPS = ["messages", "family", "reminders", "games", "security"] as const;
export type PushGroup = (typeof PUSH_GROUPS)[number];
export const PUSH_GROUP_LABELS: Record<PushGroup, string> = {
  messages: tKey("Messages"),
  family: tKey("Family activity"),
  reminders: tKey("Reminders"),
  games: tKey("Games"),
  security: tKey("Security"),
};
const MESSAGE_TYPES = ["NEW_FAMILY_MESSAGE", "NEW_DM", "MENTION", "REPLY", "REACTION"];
const REMINDER_TYPES = ["EVENT_REMINDER", "TASK_DEADLINE", "BIRTHDAY_REMINDER"];
export const pushGroup = (type: string): PushGroup =>
  type === "SECURITY_ALERT"
    ? "security"
    : type.startsWith("GAME_")
      ? "games"
      : MESSAGE_TYPES.includes(type)
        ? "messages"
        : REMINDER_TYPES.includes(type)
          ? "reminders"
          : "family";

export const CHAT_LEVELS = ["all", "mentions", "none"] as const;
export type ChatLevel = (typeof CHAT_LEVELS)[number];
export const CHAT_LEVEL_LABELS: Record<ChatLevel, string> = {
  all: tKey("All messages"),
  mentions: tKey("Mentions and replies only"),
  none: tKey("Nothing"),
};

export const MUTE_CHOICES = ["1h", "8h", "1w", "forever"] as const;
export type MuteChoice = (typeof MUTE_CHOICES)[number];
export const MUTE_LABELS: Record<MuteChoice, string> = {
  "1h": tKey("For 1 hour"),
  "8h": tKey("For 8 hours"),
  "1w": tKey("For 1 week"),
  forever: tKey("Until I turn it back on"),
};
const HOUR = 3_600_000;
/** Null means until it is turned back on. */
export const muteEnd = (choice: MuteChoice, now: number) =>
  choice === "forever" ? null : new Date(now + { "1h": HOUR, "8h": 8 * HOUR, "1w": 168 * HOUR }[choice]);
export const isMuted = (row: { muted: boolean; mutedUntil: Date | null } | null | undefined, now: number) =>
  Boolean(row?.muted && (!row.mutedUntil || row.mutedUntil.getTime() > now));

/** Times are "HH:MM" on the clock of `timeZone`; days are those it starts on, 0 for Sunday. */
export type QuietHours = {
  enabled: boolean;
  start: string;
  end: string;
  days: number[];
  timeZone: string;
  allowDirect: boolean;
};
export const DEFAULT_QUIET: QuietHours = {
  enabled: false,
  start: "22:00",
  end: "07:00",
  days: [0, 1, 2, 3, 4, 5, 6],
  timeZone: "UTC",
  allowDirect: false,
};

export type NotificationSettings = {
  chat: ChatLevel;
  categories: Record<Category, boolean>;
  quiet: QuietHours;
  /** What reaches a phone while Famora is closed. */
  push: {
    /** False until this server can send at all. */
    available: boolean;
    enabled: boolean;
    chat: ChatLevel;
    categories: Record<Category, boolean>;
    lockScreen: LockScreen;
  };
  /** Where this account is or was used, the latest first. */
  devices: { id: string; installId: string | null; name: string; lastSeen: string | null; push: boolean }[];
  /** Conversations muted right now. `until` is null until turned back on. */
  muted: { id: string; name: string; until: string | null }[];
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * Reads the member's own clock, so quiet hours keep their times when daylight
 * saving starts or ends. A night that passes midnight belongs to the day it
 * started on.
 */
export function isQuiet(quiet: QuietHours, now: Date): boolean {
  if (!quiet.enabled) return false;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: quiet.timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  const day = WEEKDAYS.indexOf(part("weekday"));
  const at = Number(part("hour")) * 60 + Number(part("minute"));
  const start = minutes(quiet.start);
  const end = minutes(quiet.end);
  if (start < end) return quiet.days.includes(day) && at >= start && at < end;
  return (quiet.days.includes(day) && at >= start) || (quiet.days.includes((day + 6) % 7) && at < end);
}

/**
 * Whether a new notification may interrupt with a banner. It is always kept in
 * the list. Do not disturb comes first: "Allow direct messages anyway" is about
 * quiet hours only.
 */
export function mayInterrupt(
  { type, direct }: { type: string; direct: boolean },
  { mode, quiet }: { mode: string; quiet: QuietHours },
  now: Date,
): boolean {
  if (type === "SECURITY_ALERT") return true;
  if (mode === "DND") return false;
  if (isQuiet(quiet, now) && !(quiet.allowDirect && direct)) return false;
  if (mode === "BUSY") return direct || type === "MENTION";
  return true;
}

/** A message someone sent to just this member or their group. */
export const isDirect = ({ type, link }: { type: string; link: string | null }) =>
  type !== "REACTION" && Boolean(link?.startsWith("/dms"));

/**
 * How a notification may reach a phone. Busy keeps the phone silent; do not
 * disturb and quiet hours keep it dark.
 */
export function pushLevel(
  item: { type: string; direct: boolean },
  { mode, quiet }: { mode: string; quiet: QuietHours },
  now: Date,
): "loud" | "silent" | "none" {
  if (mayInterrupt(item, { mode, quiet }, now)) return "loud";
  return mode === "BUSY" && mayInterrupt(item, { mode: "AUTOMATIC", quiet }, now) ? "silent" : "none";
}

/** One line of the notification list. */
export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
  /** How many messages or reactions it stands for. */
  count: number;
  conversationId: string | null;
};
/** What an open app needs to know: the badge, and what is new. */
export type LiveNotifications = {
  unread: number;
  latest: (NotificationItem & { banner: boolean })[];
};
