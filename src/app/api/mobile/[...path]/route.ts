import { NextRequest, NextResponse } from "next/server";
import { visibleMemberFilter } from "@/lib/authorization/roles";
import { withNativeAuth } from "@/lib/auth/native-context";
import { getAccessState } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma/client";
import { env } from "@/lib/env";
import { modules, type ModuleKey } from "@/lib/workspace";
import { requireAccess } from "@/server/workspace-access";
import { resolveEffectivePermissions } from "@/lib/authorization/authorization";
import { loadWorkspace } from "@/server/queries/workspace";
import { listFamilyMembers } from "@/server/queries/members";
import {
  saveWorkspaceItem,
  deleteWorkspaceItem,
  voteInPoll,
} from "@/server/actions/workspace";
import { beat, chooseStatus, forgetDevice, mayShareTyping } from "@/server/status";
import { preferenceSections } from "@/lib/preferences";
import { mentionable } from "@/server/chat-notifications";
import {
  changeNotificationSettings,
  listNotifications,
  liveNotifications,
  muteConversation,
  muteOf,
  readNotifications,
  readNotificationSettings,
} from "@/server/notification-settings";
import { registerPhone, removeDevice, sendTest, stopPhone } from "@/server/push/devices";
import { findFamilyEvent } from "@/server/queries/agenda";
import { preferencesForUser } from "@/server/queries/preferences";
import {
  saveProfile,
  savePreferences,
  markNotificationsRead,
} from "@/server/actions/account";
import {
  createDirectConversation,
  sendDirectMessage,
} from "@/server/actions/dms";
import {
  fetchAgendaRange,
  createAgendaEvent,
  updateAgendaEvent,
  deleteAgendaEvent,
  updateRsvp,
} from "@/server/actions/agenda";
import {
  fetchEventDetails,
  changeEventDetails,
} from "@/server/actions/event-details";
import {
  fetchNoteHistory,
  restoreNoteVersion,
} from "@/server/actions/notebook";
import {
  getOrCreateFamilyChatConversation,
  listFamilyMessages,
  listPinnedMessages,
  listSavedMessages,
} from "@/server/queries/chat";
import {
  finalizeChatMessage,
  openChatFile,
  cancelUploadStaging,
  createChatUpload,
  createUploadStaging,
} from "@/server/actions/attachments";
import {
  editFamilyMessage,
  deleteFamilyMessage,
  toggleMessageReaction,
  togglePinMessage,
  toggleSaveMessage,
} from "@/server/actions/chat";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { CHAT_BUCKET } from "@/lib/storage/chat-files";
import { z } from "zod";
import { mobileAdmin, mobileSearch } from "@/server/queries/mobile";
import { getT } from "@/lib/i18n/server";
import type { Translator } from "@/lib/i18n/types";

// Text props in screen and settings definitions the app shows as-is.
const TEXT_KEYS = new Set(["title", "label", "description", "placeholder", "hint"]);
/** Copy of a config object with its user-facing labels translated. */
function localized<T>(value: T, t: Translator): T {
  if (Array.isArray(value)) return value.map((v) => localized(v, t)) as T;
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      TEXT_KEYS.has(key) && typeof v === "string" ? t(v) : localized(v, t),
    ]),
  ) as T;
}
import { administer } from "@/server/actions/admin";
import {
  listFamilyEventCategories,
  listFamilyMembersForAgenda,
} from "@/server/queries/agenda";
import {
  listQuizLibrary,
  getQuiz,
  listRecentGames,
  listMyActiveGames,
  getResults,
  listQuizCategories,
  signQuizImages,
} from "@/server/queries/games";
import {
  saveQuiz,
  setQuizPublished,
  duplicateQuiz,
  deleteQuiz,
  createQuizCategory,
  deleteQuizCategory,
  getQuizSharing,
  saveQuizSharing,
  uploadQuizImage,
  createVideoUpload,
  confirmQuizVideo,
} from "@/server/actions/games";
import {
  createGameSession,
  joinGameSession,
  removeGamePlayer,
  renameInGame,
  restoreGamePlayer,
  syncGameSession,
  updateGameSettings,
  rerollGameNamesAction,
  hostGameAction,
  hostSlideAction,
  signCurrentSlideMedia,
  usesNewSlides,
  takeOverGameHost,
  submitGameAnswer,
  leaveGameSession,
  checkGameCode,
  getMyAvatar,
  saveMyAvatar,
  updateMyGameAvatar,
  setLobbyLock,
} from "@/server/actions/game-session";
import {
  cancelSharedDraft,
  checkSharedUpload,
  createSharedLink,
  createSharedUpload,
  deleteShared,
  openSharedFile,
  publishShared,
  replaceSharedFile,
  restoreShared,
  setSharedPinned,
  updateShared,
} from "@/server/actions/shared";
import { getShared, listDeletedShared, listShared, listSharedAudience, searchShared } from "@/server/queries/shared";
import { SharedError } from "@/server/shared/access";
import type { SyncRequest } from "@/lib/tools/records";
import { syncToolRecords, ToolSyncError } from "@/server/tools/sync";
import { tellPhones } from "@/server/tools/tell-phones";
import { tKey } from "@/lib/games/builder/limits";
import { NEWEST_SLIDE_LEVEL, type VideoContent } from "@/lib/games/builder/slides";
import { unblockPlayer } from "@/server/actions/game-players";
import { GameError, type GameResult } from "@/server/games/access";
import { TABLE_ACTION, mobileTableAction, mobileTables } from "@/server/games/tables/mobile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function kindOf(value: string): ModuleKey {
  if (!Object.hasOwn(modules, value)) throw new Error("Unknown tool.");
  return value as ModuleKey;
}
const objectForm = (value: Record<string, unknown> = {}) => {
  const form = new FormData();
  for (const [key, item] of Object.entries(value))
    if (item != null) form.set(key, String(item));
  return form;
};
/** The message a notification led to: the answer goes back far enough. */
const reachOf = (request: NextRequest) =>
  z.string().uuid().safeParse(request.nextUrl.searchParams.get("message")).data;
class PayloadTooLarge extends Error {}
/** Apps send the highest slide level they can draw (see slideLevel). */
const SLIDES_HEADER = "x-famora-slides";
const UPDATE_APP = tKey("Update the Famora app to use this quiz.");
// Keep native multipart requests below the hosting platform's 4.5 MB limit.
// Enforce the bound while streaming too, including requests without Content-Length.
async function boundedBody(request: NextRequest) {
  const max = 4 * 1024 * 1024 + 64 * 1024;
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new PayloadTooLarge();
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
async function formBody(request: NextRequest) {
  return new Response(await boundedBody(request), {
    headers: { "Content-Type": request.headers.get("content-type") ?? "" },
  }).formData();
}
async function jsonBody(request: NextRequest): Promise<unknown> {
  return JSON.parse(new TextDecoder().decode(await boundedBody(request)));
}
async function handle(request: NextRequest, context: Context) {
  const { path } = await context.params;
  const t = await getT();
  const appSlides = Number(request.headers.get(SLIDES_HEADER)) || 0;
  // Only apps behind the newest level need their quizzes checked.
  const oldApp = appSlides < NEWEST_SLIDE_LEVEL;
  const needsUpdate = (ref: Parameters<typeof usesNewSlides>[0], level = appSlides) =>
    oldApp ? usesNewSlides(ref, level) : Promise.resolve(false);
  if (request.method === "GET" && path.join("/") === "config")
    return json({
      supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
      supabaseKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });
  const bearer = request.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/i)?.[1];
  if (!bearer || bearer.length > 8192)
    return json({ error: t("Sign in to Famora.") }, 401);
  if (
    Number(request.headers.get("content-length") ?? 0) >
    4 * 1024 * 1024 + 64 * 1024
  )
    return json({ error: t("Choose a file smaller than 4 MB.") }, 413);
  return withNativeAuth(bearer, async () => {
    try {
      const access = await getAccessState();
      if (access.status !== "authorized")
        return json(
          {
            error:
              access.status === "denied"
                ? t("This account does not have family access.")
                : t("Your session has expired."),
          },
          access.status === "denied" ? 403 : 401,
        );
      const [resource, id, detail] = path;
      if (request.method === "GET") {
        if (resource === "session") {
          const [user, family, features, preferences, notificationSettings] = await Promise.all([
            prisma.user.findUnique({
              where: { id: access.user.id },
              select: {
                id: true,
                displayName: true,
                email: true,
                avatarUrl: true,
                birthday: true,
                phone: true,
                bio: true,
                timezone: true,
                language: true,
              },
            }),
            prisma.family.findUnique({
              where: { id: access.familyId },
              select: { id: true, name: true },
            }),
            prisma.familyFeature.findMany({
              where: { familyId: access.familyId },
              select: { key: true, enabled: true },
            }),
            preferencesForUser(access.user.id),
            readNotificationSettings(access),
          ]);
          const permissions = [
            ...resolveEffectivePermissions(access.membership),
          ];
          return json({
            user,
            family,
            memberId: access.memberId,
            role: access.displayRole,
            permissions,
            // Older apps still show the switches of the first five categories.
            preferences: { ...preferences, notifications: notificationSettings.categories },
            shareTyping: mayShareTyping(access, preferences),
            preferenceSections: localized(preferenceSections, t),
            modules: localized(
              Object.fromEntries(
                Object.entries(modules).filter(
                  ([, m]) =>
                    permissions.includes(m.read) &&
                    features.find((f) => f.key === m.feature)?.enabled !== false,
                ),
              ),
              t,
            ),
            features,
          });
        }
        if (resource === "games") {
          const target = path[1];
          if (target === "library") {
            const params = request.nextUrl.searchParams;
            return json({
              items: await listQuizLibrary({
                search: params.get("search") ?? undefined,
                category: params.get("category") ?? undefined,
              }),
            });
          }
          // A quiz's page (preview) or the builder's copy with its answers
          // (edit: creator or moderator only), with short-lived image links.
          if ((target === "quiz" || target === "edit") && path[2]) {
            // Apps from the first slides could open a preview, but can't draw a map pin.
            if (await needsUpdate({ quizId: path[2] }, target === "edit" ? appSlides : Math.max(appSlides, 1)))
              return json({ error: t(UPDATE_APP), reason: "UPDATE_APP" }, 400);
            const quiz = await getQuiz(path[2], target === "edit" ? "edit" : "preview");
            const images = await signQuizImages([
              quiz.coverImagePath,
              ...quiz.questions.flatMap((q) => {
                const source = q.type === "VIDEO" ? (q.content as VideoContent).source : null;
                return [q.imagePath, ...q.options.map((o) => o.imagePath), source?.kind === "upload" ? source.path : null];
              }),
            ]);
            return json({ ...quiz, images });
          }
          // Links to the current slide's image, puzzle pictures or video.
          if (target === "media" && path[2]) {
            const result = await signCurrentSlideMedia({ sessionId: path[2] });
            if (!result.ok) return json({ error: t(result.error) }, 400);
            return json(result.data);
          }
          if (target === "categories") return json(await listQuizCategories());
          if (target === "sharing" && path[2]) {
            const result = await getQuizSharing(path[2]);
            if (!result.ok) return json({ error: t(result.error) }, 400);
            return json(result.data);
          }
          if (target === "recent") return json({ items: await listRecentGames(), active: await listMyActiveGames() });
          if (target === "session" && path[2]) {
            if (await needsUpdate({ sessionId: path[2] }, Math.max(appSlides, 1)))
              return json({ error: t(UPDATE_APP), reason: "UPDATE_APP" }, 400);
            const result = await syncGameSession({ sessionId: path[2] });
            if (!result.ok) return json({ error: result.error }, 400);
            return json(result.data);
          }
          if (target === "results" && path[2]) {
            const result = await getResults(path[2]);
            if (!result.ok) return json({ error: result.error }, 400);
            return json(result.data);
          }
          if (target === "avatar") {
            const result = await getMyAvatar();
            if (!result.ok) return json({ error: result.error }, 400);
            return json(result.data);
          }
          if (target === "check" && path[2]) {
            const result = await checkGameCode({ code: path[2] });
            if (!result.ok) return json({ error: t(result.error) }, 400);
            return json(result.data);
          }
          const table = await mobileTables(path.slice(1));
          if (table) return table.ok ? json(table.data) : json({ error: t(table.error), reason: table.reason }, 400);
        }
        // The Shared section: a page of posts, or one of its other screens.
        if (resource === "shared") {
          if (!id) return json(await listShared(Object.fromEntries(request.nextUrl.searchParams)));
          if (id === "post" && detail) return json(await getShared(detail));
          if (id === "deleted") return json({ items: await listDeletedShared() });
          if (id === "people") return json({ items: await listSharedAudience() });
        }
        if (resource === "workspace")
          return json({
            ...(await loadWorkspace(kindOf(id))),
            config: localized(modules[kindOf(id)], t),
          });
        if (resource === "search") {
          const query = request.nextUrl.searchParams.get("q") ?? "";
          // Older apps can't open a shared post, so they don't ask for them.
          const [found, posts] = await Promise.all([
            mobileSearch(query),
            request.nextUrl.searchParams.get("shared") ? searchShared(query) : [],
          ]);
          return json([...found, ...posts.map((post) => ({ ...post, type: "Shared", path: `/shared/${post.id}` }))]);
        }
        if (resource === "admin")
          return json(await mobileAdmin(id || "overview"));
        if (resource === "agenda-meta") {
          await requireAccess("agenda.read", "agenda");
          const [categories, members] = await Promise.all([
            listFamilyEventCategories(access.familyId),
            listFamilyMembersForAgenda(access.familyId, access.internalRole),
          ]);
          return json({ categories, members });
        }
        if (resource === "history")
          return json(await fetchNoteHistory(id, detail === "personal"));
        if (resource === "agenda")
          return json(
            await fetchAgendaRange(
              request.nextUrl.searchParams.get("start") ??
                new Date().toISOString(),
              request.nextUrl.searchParams.get("end") ??
                new Date(Date.now() + 31 * 86400000).toISOString(),
            ),
          );
        if (resource === "event" && detail === "summary") {
          await requireAccess("agenda.read", "agenda");
          const event = await findFamilyEvent(access.familyId, access.memberId, z.string().uuid().parse(id));
          return event ? json(event) : json({ error: t("Event not found.") }, 404);
        }
        if (resource === "event") return json(await fetchEventDetails(id));
        if (resource === "notification-settings") return json(await readNotificationSettings(access));
        if (resource === "chat") {
          await requireAccess("chat.read", "chat");
          const settings = await prisma.familySettings.findUnique({
            where: { familyId: access.familyId },
          });
          if (settings?.chatEnabled === false)
            return json({ error: t("Family chat is disabled.") }, 403);
          const conversationId = await getOrCreateFamilyChatConversation(
            access.familyId,
            access.memberId,
          );
          const [people, mute, messages, pinnedMessages, savedMessages] = await Promise.all([
            mentionable(prisma, { id: conversationId, type: "FAMILY_CHAT", familyId: access.familyId }),
            muteOf(access, conversationId),
            listFamilyMessages(conversationId, access.memberId, { reach: reachOf(request) }),
            listPinnedMessages(conversationId, access.memberId),
            listSavedMessages(conversationId, access.memberId),
          ]);
          return json({
            conversationId,
            people: people.filter((person) => person.memberId !== access.memberId),
            mute,
            messages,
            pinnedMessages,
            savedMessages,
          });
        }
        if (resource === "dms") {
          await requireAccess("dms.read", "dms");
          const conversations = await prisma.conversation.findMany({
            where: {
              familyId: access.familyId,
              type: "DM",
              members: { some: { memberId: access.memberId } },
            },
            select: {
              id: true,
              members: {
                select: {
                  memberId: true,
                  member: {
                    select: { user: { select: { displayName: true } } },
                  },
                },
              },
            },
            orderBy: { updatedAt: "desc" },
          });
          const active = id && conversations.find((c) => c.id === id);
          if (id && !active)
            return json({ error: t("Conversation not available.") }, 404);
          const messages = active
            ? (await listFamilyMessages(active.id, access.memberId, { take: 100, deleted: false, reach: reachOf(request) })).map(
                // Older apps read the sender's name and ID from these places.
                (message) => ({
                  ...message,
                  senderMemberId: message.isMine ? access.memberId : (message.sender?.memberId ?? null),
                  sender: message.sender && {
                    ...message.sender,
                    user: { displayName: message.sender.displayName },
                  },
                }),
              )
            : [];
          const members = await prisma.familyMember.findMany({
            where: {
              familyId: access.familyId,
              status: "ACTIVE",
              ...visibleMemberFilter(access.internalRole),
              id: { not: access.memberId },
            },
            select: { id: true, user: { select: { displayName: true } } },
          });
          if (
            active &&
            access.internalRole !== "HIDDEN_ADMIN" &&
            (await preferencesForUser(access.user.id)).privacy?.readReceipts !==
              false
          ) {
            await prisma.conversationMember.updateMany({
              where: { conversationId: id, memberId: access.memberId },
              data: { lastReadAt: new Date() },
            });
          }
          const [people, mute] = active
            ? await Promise.all([
                mentionable(prisma, { id: active.id, type: "DM", familyId: access.familyId }),
                muteOf(access, active.id),
              ])
            : [[], null];
          return json({
            conversations,
            messages,
            members,
            people: people.filter((person) => person.memberId !== access.memberId),
            mute,
          });
        }
        if (resource === "notifications") {
          await requireAccess("notifications.read");
          return json(id === "live" ? await liveNotifications(access) : await listNotifications(access));
        }
        if (resource === "members") {
          return json(await listFamilyMembers());
        }
      } else if (request.method === "DELETE" && resource === "workspace") {
        return json(
          await deleteWorkspaceItem(
            kindOf(id),
            z.string().uuid().parse(detail),
          ),
        );
      } else if (request.method === "POST") {
        if (resource === "admin")
          return json(await administer(id, await formBody(request)));
        if (resource === "workspace")
          return json(
            await saveWorkspaceItem(
              kindOf(id),
              detail ? z.string().uuid().parse(detail) : null,
              await formBody(request),
            ),
          );
        if (resource === "profile")
          return json(await saveProfile(await formBody(request)));
        if (resource === "preferences")
          return json(await savePreferences(id, await formBody(request)));
        if (resource === "tools-sync") {
          // The phone names whose records it sends; see src/app/api/tools/sync.
          if (request.headers.get("x-famora-user") !== access.user.id) return json({ error: t("Your session has expired.") }, 401);
          const body = (await jsonBody(request)) as SyncRequest;
          const answer = await syncToolRecords(access.user.id, body);
          tellPhones(access.user.id, body.changes, answer.accepted);
          return json(answer);
        }
        // A quiz cover or question image (PNG, JPEG, WebP or GIF, 4 MB).
        if (resource === "games-image") {
          const result = await uploadQuizImage(await formBody(request));
          if (!result.ok) return json({ error: t(result.error) }, 400);
          return json(result.data);
        }
        // Apps that can't upload straight to storage yet send files through here.
        if (resource === "chat-upload") {
          const form = await formBody(request);
          const file = form.get("file");
          if (!(file instanceof File) || file.size > 4 * 1024 * 1024)
            return json({ error: t("Choose a file smaller than 4 MB.") }, 400);
          const voice = form.get("voice") === "true";
          const staged = await createUploadStaging(
            file.name,
            voice ? "VOICE" : "ATTACHMENT",
          );
          if (!staged.ok) return json(staged, 400);
          const uploaded = await getSupabaseAdminClient()
            .storage.from(CHAT_BUCKET)
            .upload(
              staged.data.path,
              new Uint8Array(await file.arrayBuffer()),
              { contentType: file.type },
            );
          if (uploaded.error) return json({ error: t("Upload failed.") }, 400);
          return json({ path: staged.data.path, fileName: file.name });
        }
        if (resource === "action") {
          const input = z
            .object({
              action: z.string(),
              id: z.string().optional(),
              value: z.string().optional(),
              data: z.record(z.string(), z.unknown()).optional(),
            })
            .parse(await jsonBody(request));
          const { action, data = {}, value = "" } = input;
          const target = input.id ?? "";
          let result: unknown;
          // Apps from before slides can't show them: say so up front rather
          // than leaving someone on an empty screen mid-game.
          if (
            (action === "game-session-create" || action === "game-session-join") &&
            (await needsUpdate({
              quizId: typeof data.quizId === "string" ? data.quizId : undefined,
              code: typeof data.code === "string" ? data.code : undefined,
            }))
          )
            return json({ error: t(UPDATE_APP), reason: "UPDATE_APP" }, 400);
          switch (action) {
            // value: "draft" (keep as a draft), "publish" (check every rule,
            // then publish) or "save" (keep the current status; the default).
            case "game-quiz-create":
            case "game-quiz-update": {
              const intent = z.enum(["draft", "publish", "save"]).catch("save").parse(value || "save");
              result = await saveQuiz(action === "game-quiz-create" ? null : target, data, intent);
              break;
            }
            case "game-quiz-sharing-save":
              result = await saveQuizSharing(target, data.rules ?? data);
              break;
            case "game-category-create":
              result = await createQuizCategory(typeof data.name === "string" ? data.name : value);
              break;
            case "game-category-delete":
              result = await deleteQuizCategory(target);
              break;
            case "game-quiz-publish":
              result = await setQuizPublished(target, data.published === true);
              break;
            case "game-quiz-duplicate":
              result = await duplicateQuiz(target);
              break;
            case "game-quiz-delete":
              result = await deleteQuiz(target);
              break;
            case "game-video-upload":
              result = await createVideoUpload(data);
              break;
            case "game-video-confirm":
              result = await confirmQuizVideo(data);
              break;
            case "game-session-create":
              result = await createGameSession(data);
              break;
            case "game-session-join":
              result = await joinGameSession(data);
              break;
            case "game-session-sync":
              result = await syncGameSession({ sessionId: target || data.sessionId });
              break;
            case "game-session-settings":
              result = await updateGameSettings({
                sessionId: target || data.sessionId,
                settings: data.settings,
              });
              break;
            case "game-session-reroll":
              result = await rerollGameNamesAction({ sessionId: target || data.sessionId });
              break;
            case "game-session-start":
            case "game-session-reveal":
            case "game-session-next":
            case "game-session-pause":
            case "game-session-end":
            case "game-session-cancel":
            case "game-session-close":
            case "game-session-previous":
              result = await hostGameAction({
                sessionId: target || data.sessionId,
                action: ({
                  "game-session-start": "START",
                  "game-session-reveal": "REVEAL",
                  "game-session-next": "NEXT",
                  "game-session-pause": "PAUSE",
                  "game-session-end": "END",
                  "game-session-cancel": "CANCEL",
                  "game-session-close": "CLOSE",
                  "game-session-previous": "PREVIOUS",
                } as Record<string, string>)[action],
                ...(typeof data.expectedVersion === "number" ? { expectedVersion: data.expectedVersion } : {}),
              });
              break;
            case "game-session-leaderboard":
              result = await syncGameSession({ sessionId: target || data.sessionId });
              break;
            case "game-session-slide":
              result = await hostSlideAction({ sessionId: target || data.sessionId, slideId: data.slideId, action: data.action });
              break;
            case "game-session-resume":
              result = await hostGameAction({ sessionId: target || data.sessionId, action: "RESUME" });
              break;
            case "game-session-takeover":
              result = await takeOverGameHost({ sessionId: target || data.sessionId });
              break;
            case "game-session-submit":
              result = await submitGameAnswer({
                sessionId: target || data.sessionId,
                sessionQuestionId: data.sessionQuestionId,
                optionIds: data.optionIds,
                pin: data.pin,
              });
              break;
            case "game-session-leave":
              result = await leaveGameSession({ sessionId: target || data.sessionId });
              break;
            case "game-session-name":
              result = await renameInGame({ sessionId: target, name: data.name });
              break;
            case "game-session-remove":
              result = await removeGamePlayer({ sessionId: target, participantId: data.participantId, block: data.block });
              break;
            case "game-session-restore":
              result = await restoreGamePlayer({ sessionId: target, participantId: data.participantId });
              break;
            case "game-player-unblock":
              result = await unblockPlayer({ memberId: target });
              break;
            case "game-avatar-save":
              result = await saveMyAvatar({ avatar: data.avatar });
              break;
            case "game-session-avatar":
              result = await updateMyGameAvatar({
                sessionId: target || data.sessionId,
                avatar: data.avatar,
                saveAvatar: data.saveAvatar === true,
              });
              break;
            case "game-lobby-lock":
            case "game-lobby-unlock":
              result = await setLobbyLock({
                sessionId: target || data.sessionId,
                locked: action === "game-lobby-lock",
                ...(typeof data.expectedVersion === "number" ? { expectedVersion: data.expectedVersion } : {}),
              });
              break;
            case "shared-upload":
              result = await createSharedUpload(data);
              break;
            case "shared-check":
              result = await checkSharedUpload(target);
              break;
            case "shared-link":
              result = await createSharedLink(value);
              break;
            case "shared-cancel":
              result = await cancelSharedDraft(target);
              break;
            case "shared-publish":
              result = await publishShared(data);
              break;
            case "shared-update":
              result = await updateShared(target, data);
              break;
            case "shared-replace":
              result = await replaceSharedFile(target, value);
              break;
            case "shared-pin":
              result = await setSharedPinned(target, value === "on");
              break;
            case "shared-delete":
              result = await deleteShared(target);
              break;
            case "shared-restore":
              result = await restoreShared(target);
              break;
            case "shared-file":
              result = await openSharedFile({ ...data, id: target });
              break;
            case "vote":
              result = await voteInPoll(target, value);
              break;
            case "event-create":
              result = await createAgendaEvent(data);
              break;
            case "event-update":
              result = await updateAgendaEvent(target, data);
              break;
            case "event-delete":
              result = await deleteAgendaEvent(target);
              break;
            case "event-detail":
              result = await changeEventDetails(
                target,
                value,
                objectForm(data),
              );
              break;
            case "rsvp":
              result = await updateRsvp(
                target,
                z.enum(["NONE", "YES", "NO", "MAYBE"]).parse(value),
              );
              break;
            case "dm-start":
              result = await createDirectConversation(target);
              break;
            case "dm-send":
              result = await sendDirectMessage(target, objectForm(data));
              break;
            case "file-upload":
              result = await createChatUpload(data);
              break;
            case "file-cancel":
              result = await cancelUploadStaging(value);
              break;
            case "file-open":
              result = await openChatFile(target, value === "download" ? "download" : "view");
              break;
            case "chat-send":
              result = await finalizeChatMessage(data);
              break;
            case "chat-edit":
              result = await editFamilyMessage(target, value);
              break;
            case "chat-delete":
              result = await deleteFamilyMessage(target);
              break;
            case "chat-react":
              result = await toggleMessageReaction(target, value);
              break;
            case "chat-pin":
              result = await togglePinMessage(target);
              break;
            case "chat-save":
              result = await toggleSaveMessage(target);
              break;
            case "status-beat":
              result = { ok: true, data: await beat(access, { ...data, platform: "android" }) };
              break;
            case "status-set":
              result = await chooseStatus(access, data);
              break;
            case "status-leave":
              result = { ok: true, data: await forgetDevice(access, value) };
              break;
            case "notifications-read":
              result = data.conversationId
                ? { ok: true, data: await readNotifications(access, { conversationId: data.conversationId }) }
                : await markNotificationsRead(target || undefined);
              break;
            case "notification-settings":
              result = await changeNotificationSettings(access, data);
              break;
            case "notification-phone-on":
              result = await registerPhone(access, data);
              break;
            case "notification-phone-off":
              result = await stopPhone(access, value);
              break;
            case "notification-test":
              result = await sendTest(access, value);
              break;
            case "notification-device-remove":
              result = await removeDevice(access, target);
              break;
            case "notification-mute":
              result = await muteConversation(access, target, value || null);
              break;
            case "note-restore":
              result = await restoreNoteVersion(
                target,
                value,
                data.personal === true,
              );
              break;
            default:
              if (action.startsWith(TABLE_ACTION)) result = await mobileTableAction(action, target, data);
              if (!result) return json({ error: t("Unknown action.") }, 400);
          }
          // Game, Shared, file and status actions return { ok, data } or { ok: false, error, issues }:
          // answer with the data, or an error status the app can show.
          if (/^(game|shared|file|status|notification)-/.test(action) && result && typeof result === "object" && "ok" in result) {
            const game = result as GameResult<unknown>;
            return game.ok
              ? json(game.data ?? { success: true })
              : json({ error: t(game.error), issues: game.issues, reason: game.reason }, 400);
          }
          return json(result ?? { success: true });
        }
      }
      return json({ error: t("Not found.") }, 404);
    } catch (error) {
      if (error instanceof PayloadTooLarge)
        return json({ error: t("Choose a file smaller than 4 MB.") }, 413);
      if (error instanceof SyntaxError)
        return json({ error: t("Invalid JSON request.") }, 400);
      // Quiz and game errors carry a message meant for the player.
      if (error instanceof GameError)
        return json({ error: t(error.message), issues: error.issues, reason: error.reason }, 400);
      if (error instanceof SharedError) return json({ error: t(error.message) }, 400);
      if (error instanceof ToolSyncError) return json({ error: t(error.message) }, 409);
      if (error instanceof z.ZodError)
        return json(
          { error: t(error.issues[0]?.message ?? "Invalid request.") },
          400,
        );
      const message = error instanceof Error ? error.message : "";
      if (/permission|disabled|not available|not found/i.test(message))
        return json({ error: message }, 403);
      console.error("Mobile API request failed", request.method, path[0]);
      return json(
        { error: t("Could not complete this request. Please try again.") },
        500,
      );
    }
  });
}
export { handle as GET, handle as POST, handle as DELETE };
