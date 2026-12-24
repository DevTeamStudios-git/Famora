"use server";
import type { MuteChoice, NotificationSettings } from "@/lib/notifications/settings";
import { changeNotificationSettings, muteConversation } from "@/server/notification-settings";
import { requireAccess } from "@/server/workspace-access";

export type SettingsChange =
  | Pick<NotificationSettings, "chat">
  | Pick<NotificationSettings, "quiet">
  | { category: keyof NotificationSettings["categories"]; enabled: boolean };

export async function saveNotificationSettings(change: SettingsChange) {
  return changeNotificationSettings(await requireAccess(), change);
}
/** Null turns the conversation back on. */
export async function setConversationMute(conversationId: string, choice: MuteChoice | null) {
  return muteConversation(await requireAccess(), conversationId, choice);
}
