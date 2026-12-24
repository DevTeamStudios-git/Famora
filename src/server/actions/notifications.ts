"use server";
import type { ChatLevel, LockScreen, MuteChoice, NotificationSettings } from "@/lib/notifications/settings";
import { changeNotificationSettings, muteConversation } from "@/server/notification-settings";
import { removeDevice } from "@/server/push/devices";
import { requireAccess } from "@/server/workspace-access";

export type SettingsChange =
  | { chat: ChatLevel }
  | { push: boolean }
  | { pushChat: ChatLevel }
  | { lockScreen: LockScreen }
  | Pick<NotificationSettings, "quiet">
  | { category: keyof NotificationSettings["categories"]; enabled: boolean; channel?: "IN_APP" | "PUSH" };

export async function saveNotificationSettings(change: SettingsChange) {
  return changeNotificationSettings(await requireAccess(), change);
}
/** Null turns the conversation back on. */
export async function setConversationMute(conversationId: string, choice: MuteChoice | null) {
  return muteConversation(await requireAccess(), conversationId, choice);
}
export async function forgetMyDevice(id: string) {
  return removeDevice(await requireAccess(), id);
}
