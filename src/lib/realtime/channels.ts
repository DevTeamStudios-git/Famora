// Realtime channel naming (§23, §42.12) and event type registry.
//
// Channels must be private and authorized by RLS — a user must never be able
// to subscribe to another family's or another user's private channel.

export const REALTIME_CHANNELS = {
  familyChat: (familyId: string) => `family:${familyId}:chat`,
  familyPresence: (familyId: string) => `family:${familyId}:presence`,
  dm: (conversationId: string) => `dm:${conversationId}`,
  agenda: (familyId: string) => `family:${familyId}:agenda`,
  familyActivity: (familyId: string) => `family:${familyId}:activity`,
  notifications: (userId: string) => `user:${userId}:notifications`,
  admin: (familyId: string) => `admin:${familyId}`,
  /** Private live-game topic; authorized by quiz_session_broadcast_receive. */
  quizSession: (sessionId: string) => `quiz:${sessionId}`,
  /** Private table topic; authorized by game_table_broadcast_receive. */
  gameTable: (tableId: string) => `game:${tableId}`,
} as const;

/** On familyActivity: someone's status changed. Carries nothing else. */
export const STATUS_EVENT = "status";

export const REALTIME_POSTGRES_TABLES = {
  messages: "messages",
  conversations: "conversations",
  calendarEvents: "calendar_events",
  tasks: "tasks",
  notifications: "notifications",
  activity: "activity_events",
  messageReactions: "message_reactions",
  pinnedMessages: "pinned_messages",
} as const;

/** Family activity feed event types (§4). */
export const ACTIVITY_TYPES = {
  EVENT_CREATED: "EVENT_CREATED",
  EVENT_UPDATED: "EVENT_UPDATED",
  FILE_UPLOADED: "FILE_UPLOADED",
  NOTE_CREATED: "NOTE_CREATED",
  ANNOUNCEMENT_PUBLISHED: "ANNOUNCEMENT_PUBLISHED",
  POLL_CREATED: "POLL_CREATED",
  MEMBER_JOINED: "MEMBER_JOINED",
  TASK_COMPLETED: "TASK_COMPLETED",
  QUIZ_CREATED: "QUIZ_CREATED",
  GAME_SESSION_STARTED: "GAME_SESSION_STARTED",
  GAME_COMPLETED: "GAME_COMPLETED",
} as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[keyof typeof ACTIVITY_TYPES];

/** Typing indicator broadcast payload. */
export type TypingPayload = {
  conversationId: string;
  memberId: string;
  displayName: string;
  isTyping: boolean;
};
/**
 * Live-game notifications on `quiz:{sessionId}`. Payloads carry only
 * `{ event, stateVersion }` — never answers, scores or identities. Clients
 * re-fetch their role-specific projection from the server.
 */
export const QUIZ_EVENTS = {
  PARTICIPANT_JOINED: "PARTICIPANT_JOINED",
  PARTICIPANT_LEFT: "PARTICIPANT_LEFT",
  PARTICIPANT_RECONNECTED: "PARTICIPANT_RECONNECTED",
  PARTICIPANT_AVATAR_UPDATED: "PARTICIPANT_AVATAR_UPDATED",
  LOBBY_LOCKED: "LOBBY_LOCKED",
  LOBBY_UNLOCKED: "LOBBY_UNLOCKED",
  SETTINGS_UPDATED: "SETTINGS_UPDATED",
  NAMES_REROLLED: "NAMES_REROLLED",
  GAME_STARTED: "GAME_STARTED",
  QUESTION_STARTED: "QUESTION_STARTED",
  SLIDE_STARTED: "SLIDE_STARTED",
  SLIDE_UPDATED: "SLIDE_UPDATED",
  ANSWERS_CLOSED: "ANSWERS_CLOSED",
  ANSWER_RECEIVED: "ANSWER_RECEIVED",
  QUESTION_REVEALED: "QUESTION_REVEALED",
  LEADERBOARD_UPDATED: "LEADERBOARD_UPDATED",
  QUESTION_ADVANCED: "QUESTION_ADVANCED",
  GAME_PAUSED: "GAME_PAUSED",
  GAME_RESUMED: "GAME_RESUMED",
  HOST_CHANGED: "HOST_CHANGED",
  GAME_COMPLETED: "GAME_COMPLETED",
  GAME_CANCELLED: "GAME_CANCELLED",
} as const;

export type QuizEvent = (typeof QUIZ_EVENTS)[keyof typeof QUIZ_EVENTS];

export type QuizEventPayload = { event: QuizEvent; stateVersion: number };
