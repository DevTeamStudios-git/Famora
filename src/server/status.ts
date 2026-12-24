import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma/client";
import type { AccessState } from "@/lib/auth/session";
import { REALTIME_CHANNELS, STATUS_EVENT } from "@/lib/realtime/channels";
import {
  CLEAR_CHOICES,
  OFFLINE_AFTER_MS,
  shownState,
  STATUS_MESSAGE_LIMIT,
  STATUS_MODES,
  type MyStatus,
  type PublicStatus,
  type StatusSnapshot,
} from "@/lib/status/status";
import { endOfDay } from "@/lib/status/end-of-day";
import type { GameResult as Result } from "@/server/games/access";

// Who is around, and what they chose to show. Everything leaves through
// `publicStatus`, so a Hidden Admin, someone who turned sharing off and someone
// who is offline are all simply missing: the reader cannot tell which it is.
// Only Hidden Admins see each other.

type Access = Extract<AccessState, { status: "authorized" }>;

/** Phones and browsers a member keeps. The oldest make room for new ones. */
const MAX_DEVICES = 20;

const loadFamily = (familyId: string, now: number) =>
  prisma.familyMember.findMany({
    where: { familyId, status: "ACTIVE" },
    select: {
      id: true,
      internalRole: true,
      chosenStatus: { select: { mode: true, emoji: true, message: true, clearsAt: true } },
      user: {
        select: {
          settings: { select: { appearanceJson: true } },
          devices: {
            where: { heartbeatAt: { gt: new Date(now - OFFLINE_AFTER_MS) } },
            select: { installId: true, heartbeatAt: true, lastActiveAt: true, foreground: true },
          },
        },
      },
    },
  });
type Row = Awaited<ReturnType<typeof loadFamily>>[number];

const AUTOMATIC = { mode: "AUTOMATIC" as const, emoji: null, message: null, clearsAt: null };
const chosen = (row: Row, now: number) =>
  row.chosenStatus && (!row.chosenStatus.clearsAt || row.chosenStatus.clearsAt.getTime() > now)
    ? row.chosenStatus
    : AUTOMATIC;

const isHidden = (row?: Row) => row?.internalRole === "HIDDEN_ADMIN";

function shares(row: Row, viewer?: Row) {
  if (isHidden(row) && !isHidden(viewer)) return false;
  const saved = row.user.settings?.appearanceJson as { privacy?: { shareStatus?: unknown } } | null | undefined;
  return saved?.privacy?.shareStatus !== false;
}

/** Without a viewer: what the whole family may see. */
function publicStatus(row: Row, now: number, viewer?: Row): PublicStatus | null {
  const { mode, emoji, message } = chosen(row, now);
  const state = shownState({ mode, devices: row.user.devices, sharing: shares(row, viewer) }, now);
  return state === "OFFLINE" ? null : { state, emoji, message };
}

function snapshot(rows: Row[], memberId: string, now: number): StatusSnapshot {
  const mine = rows.find((row) => row.id === memberId);
  const members: StatusSnapshot["members"] = {};
  for (const row of rows) {
    const status = publicStatus(row, now, mine);
    if (status) members[row.id] = status;
  }
  const own = mine ? chosen(mine, now) : AUTOMATIC;
  const me: MyStatus = {
    mode: own.mode,
    emoji: own.emoji,
    message: own.message,
    clearsAt: own.clearsAt?.toISOString() ?? null,
    state: shownState({ mode: own.mode, devices: mine?.user.devices ?? [], sharing: true }, now),
    shared: mine ? shares(mine) : false,
    ...(mine && isHidden(mine) && shares(mine, mine) ? { hiddenAdmins: true as const } : {}),
  };
  // On their own card people see how they really are, like on their avatar.
  // Nobody else gets this answer.
  if (me.state === "OFFLINE") delete members[memberId];
  else members[memberId] = { state: me.state, emoji: me.emoji, message: me.message };
  return { me, members };
}

/** Tells open apps to read again. It names nobody. */
async function signal(familyId: string) {
  try {
    await prisma.$executeRaw`select realtime.send('{}'::jsonb, ${STATUS_EVENT}, ${REALTIME_CHANNELS.familyActivity(familyId)}, true)`;
  } catch {
    // They also ask every minute.
  }
}

export async function readStatuses(access: Pick<Access, "familyId" | "memberId">): Promise<StatusSnapshot> {
  const now = Date.now();
  return snapshot(await loadFamily(access.familyId, now), access.memberId, now);
}

/** Runs a change, and signals when others see something different after it. */
async function changing(access: Access, change: (now: number) => Promise<unknown>) {
  const now = Date.now();
  const seen = (rows: Row[]) => {
    const row = rows.find((entry) => entry.id === access.memberId);
    return JSON.stringify(row ? publicStatus(row, now) : null);
  };
  const before = await loadFamily(access.familyId, now);
  await change(now);
  const after = await loadFamily(access.familyId, now);
  if (seen(before) !== seen(after)) await signal(access.familyId);
  return snapshot(after, access.memberId, now);
}

const beatSchema = z.object({
  install: z.string().uuid(),
  platform: z.enum(["web", "android"]),
  name: z.string().trim().max(60).optional(),
  /** Whether Famora is on screen, and seconds since the last touch or key. */
  foreground: z.boolean(),
  idle: z.number().min(0).max(86_400 * 30),
});

/** "Chrome on Windows", for the list of devices. */
export function browserName(agent: string | null) {
  const of = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(agent ?? ""))?.[1];
  const browser = of([[/Edg/, "Edge"], [/OPR/, "Opera"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  const system = of([[/Android/, "Android"], [/iPhone|iPad/, "iOS"], [/Windows/, "Windows"], [/Mac OS/, "macOS"], [/CrOS/, "ChromeOS"], [/Linux/, "Linux"]]);
  return [browser ?? "Browser", system].filter(Boolean).join(" on ");
}

/** One sign of life from a device. Answers with everyone's status. */
export async function beat(access: Access, input: unknown, agent: string | null = null): Promise<StatusSnapshot> {
  const { install, platform, name, foreground, idle } = beatSchema.parse(input);
  const userId = access.user.id;
  return changing(access, async (now) => {
    const active = new Date(now - idle * 1000);
    const known = await prisma.userDevice.findUnique({
      where: { userId_installId: { userId, installId: install } },
      select: { id: true, lastActiveAt: true },
    });
    const seen = {
      heartbeatAt: new Date(now),
      foreground,
      lastActiveAt: known?.lastActiveAt && known.lastActiveAt > active ? known.lastActiveAt : active,
    };
    if (known) return prisma.userDevice.updateMany({ where: { id: known.id }, data: seen });
    const old = await prisma.userDevice.findMany({
      where: { userId },
      orderBy: { heartbeatAt: { sort: "desc", nulls: "last" } },
      skip: MAX_DEVICES - 1,
      select: { id: true },
    });
    if (old.length) await prisma.userDevice.deleteMany({ where: { id: { in: old.map((device) => device.id) } } });
    // Two tabs may start together: the second one finds the first one's row.
    await prisma.userDevice.createMany({
      data: [{ userId, installId: install, platform, deviceName: name || (platform === "web" ? browserName(agent) : "Android"), ...seen }],
      skipDuplicates: true,
    });
  });
}

/** Forgets a device, or all of them, when someone signs out. */
export async function forgetDevice(access: Access, install?: unknown) {
  const installId = install === undefined ? undefined : z.string().uuid().parse(install);
  await changing(access, () => prisma.userDevice.deleteMany({ where: { userId: access.user.id, installId } }));
}

const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\uFE0F?\u20E3)/u;
const blank = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() || null : value ?? null);
const choiceSchema = z.object({
  mode: z.enum(STATUS_MODES),
  emoji: z.preprocess(
    blank,
    z.string().max(32).regex(EMOJI, "Choose one emoji.")
      .refine((text) => [...new Intl.Segmenter().segment(text)].length === 1, "Choose one emoji.")
      .nullable(),
  ),
  message: z.preprocess(blank, z.string().max(STATUS_MESSAGE_LIMIT, "Keep your message to 80 characters.").nullable()),
  clear: z.enum(CLEAR_CHOICES),
  timeZone: z.string().max(64).optional(),
});
const HOUR = 3_600_000;

/** Only ever the caller's own: there is no member to name. */
export async function chooseStatus(access: Access, input: unknown): Promise<Result<StatusSnapshot>> {
  const parsed = choiceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { mode, emoji, message, clear, timeZone } = parsed.data;
  const memberId = access.memberId;
  if (mode === "AUTOMATIC" && !emoji && !message)
    return { ok: true, data: await changing(access, () => prisma.memberStatus.deleteMany({ where: { memberId } })) };

  const now = new Date();
  let clearsAt: Date | null = null;
  if (clear === "keep") {
    const current = await prisma.memberStatus.findUnique({ where: { memberId }, select: { clearsAt: true } });
    clearsAt = current?.clearsAt ?? null;
    if (!current || (clearsAt && clearsAt <= now))
      return { ok: false, error: "Your last status has already ended. Choose again when to clear it." };
  } else if (clear === "today") {
    try {
      clearsAt = endOfDay(now, timeZone || "UTC");
    } catch {
      return { ok: false, error: "Enter a valid time zone, such as America/Toronto." };
    }
  } else if (clear !== "never") {
    clearsAt = new Date(now.getTime() + { "30m": HOUR / 2, "1h": HOUR, "4h": 4 * HOUR }[clear]);
  }
  const data = { mode, emoji, message, clearsAt };
  return {
    ok: true,
    data: await changing(access, () =>
      prisma.memberStatus.upsert({ where: { memberId }, create: { memberId, ...data }, update: data }),
    ),
  };
}

/** After someone turns sharing on or off. A Hidden Admin never causes a signal. */
export async function sharingChanged(access: Access) {
  if (access.internalRole !== "HIDDEN_ADMIN") await signal(access.familyId);
}

/** Whether this member's typing may be shown: a Hidden Admin's gives them away. */
export const mayShareTyping = (access: Access, preferences: Record<string, Record<string, unknown>>) =>
  access.internalRole !== "HIDDEN_ADMIN" && preferences.privacy?.showPresence !== false;
