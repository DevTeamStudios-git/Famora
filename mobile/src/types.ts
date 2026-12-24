export type Field = {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: readonly string[];
  choices?: { value: string; label: string }[];
  multiple?: boolean;
};
export type Values = Record<
  string,
  string | boolean | number | null | undefined
>;
export type PickedFile = {
  uri: string;
  name: string;
  type: string;
  size?: number;
  durationMs?: number;
};
export type Tool = {
  title: string;
  path: string;
  read: string;
  create: string;
  update: string;
  delete: string;
  fields: Field[];
};
export type WorkspaceItem = {
  id: string;
  title: string;
  body: string;
  detail?: string;
  values: Values;
  url?: string;
  mediaType?: string;
  canEdit?: boolean;
  canDelete?: boolean;
  pending?: boolean;
  options?: { id: string; label: string; votes: number; mine: boolean }[];
};
export type Workspace = {
  config: Tool;
  items: WorkspaceItem[];
  members: { id: string; name: string }[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};
export type User = {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  phone?: string;
  bio?: string;
  birthday?: string;
  timezone?: string;
  language?: string;
};
export type AppSession = {
  user: User;
  family: { id: string; name: string };
  memberId: string;
  role: string;
  permissions: string[];
  modules: Record<string, Tool>;
  features: { key: string; enabled: boolean }[];
  preferences: Record<string, Values>;
  /** Missing from servers that leave it to the preference. */
  shareTyping?: boolean;
  preferenceSections: Record<
    string,
    { title: string; fields: Field[]; defaults: Values }
  >;
};
export type Route = {
  name: string;
  id?: string;
  kind?: string;
  section?: string;
  /** The message to show, in a conversation. */
  message?: string;
  item?: AgendaEvent;
};
export type AgendaEvent = {
  id: string;
  title: string;
  description?: string;
  startAt: string;
  endAt: string;
  seriesStartAt?: string;
  seriesEndAt?: string;
  version: number;
  location?: string;
  videoCallLink?: string;
  allDay: boolean;
  visibility: string;
  createdByMemberId: string;
  recurrenceRule?: string;
  timeZone?: string;
  categoryId?: string;
  category?: { name: string; color: string };
  attendees: {
    memberId: string;
    rsvp: string;
    member: { displayName: string };
  }[];
  reminders?: { minutesBefore: number }[];
};
export type ChatAttachment = {
  id: string;
  /** Short-lived addresses; the server makes new ones on request. */
  url?: string | null;
  posterUrl?: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  caption?: string | null;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  pages?: number | null;
  /** The first lines of a text file. */
  excerpt?: string | null;
};
export type ChatMessage = {
  id: string;
  body: string;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
  sender?: { memberId: string; displayName: string; avatarUrl?: string };
  replyTo?: { id: string; body: string; deleted?: boolean; sender?: { displayName: string } };
  isMine: boolean;
  isPinned: boolean;
  isSavedByMe: boolean;
  pending?: boolean;
  reactions: { emoji: string; count: number; reactedByMe: boolean }[];
  /** Names written with @ in it. */
  mentions?: string[];
  attachments: ChatAttachment[];
  voiceDurationMs?: number | null;
};
/** What a conversation also sends: who can be mentioned, and whether it is muted. */
export type ConversationExtras = {
  people?: { memberId: string; name: string }[];
  mute?: { until: string | null } | null;
};
export type DMData = ConversationExtras & {
  conversations: {
    id: string;
    members: { memberId: string; member: { user: { displayName: string } } }[];
  }[];
  members: { id: string; user: { displayName: string } }[];
  messages: ChatMessage[];
};

export type GameQuestionType =
  | 'SINGLE_CHOICE'
  | 'TRUE_FALSE'
  | 'MULTIPLE_SELECT';
export type GameOption = {
  id: string;
  text: string;
  position: number;
  isCorrect?: boolean;
};
export type GameQuestion = {
  id: string;
  type: GameQuestionType;
  prompt: string;
  explanation?: string | null;
  imagePath?: string | null;
  timeLimitSeconds: number;
  points: number;
  position: number;
  options: GameOption[];
};
export type GameQuiz = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  categoryLabel: string;
  language: string;
  accentColor?: string | null;
  coverImagePath?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  creatorName?: string;
  isMine?: boolean;
  questionCount: number;
  slideCount?: number;
  estimatedSeconds: number;
  completedSessions?: number;
  lastPlayedAt?: string | null;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
  canHost: boolean;
  canPreview: boolean;
  canDuplicate?: boolean;
  canManage?: boolean;
};
import type { SlideContent, SlideType } from './builder';
/** A quiz's questions as its page (or the builder) sees them. */
export type GameQuizQuestion = {
  id: string;
  type: SlideType;
  prompt: string;
  description: string | null;
  content: SlideContent;
  explanation: string | null;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  position: number;
  options: {
    id: string;
    text: string;
    position: number;
    isCorrect?: boolean;
    description: string | null;
    imagePath: string | null;
  }[];
};
export type GameQuizDetail = GameQuiz & {
  includesAnswers: boolean;
  questions: GameQuizQuestion[];
  /** Short-lived links for the cover and question images, by storage path. */
  images: Record<string, string>;
};
export type GameCategories = {
  builtIn: { key: string; label: string }[];
  custom: { id: string; name: string; canDelete: boolean }[];
};
export type QuizScope = 'EVERYONE' | 'OWNER' | 'CUSTOM';
export type QuizSharingAction =
  | 'VIEW'
  | 'PREVIEW'
  | 'HOST'
  | 'DUPLICATE'
  | 'EDIT'
  | 'MANAGE';
export type QuizSharingRules = Record<
  QuizSharingAction,
  { scope: QuizScope; memberIds: string[] }
>;
export type QuizSharing = {
  quizId: string;
  ownerName: string;
  rules: QuizSharingRules;
  members: { id: string; name: string; avatarUrl: string | null }[];
};
export type GameLibrary = { items: GameQuiz[] };
export type GameSettings = {
  nameMode: 'RANDOM' | 'FAMILY';
  language: string;
  timerSeconds: number;
  timerMode: 'PER_QUESTION' | 'GLOBAL';
  scoringMode: 'STANDARD' | 'CLASSIC' | 'RELAXED' | 'CUSTOM';
  shuffleQuestions: boolean;
  shuffleAnswers: boolean;
  revealMode: 'AUTO' | 'MANUAL';
  showExplanations: boolean;
  leaderboardFrequency: 'EVERY' | 'EVERY_TWO' | 'END';
  minPlayers: number;
  maxPlayers: number;
  allowReconnect: boolean;
  autoAdvance: boolean;
  autoAdvanceSeconds: number;
  allowPause: boolean;
  sound: boolean;
  transitionSounds: boolean;
  countdownSound: boolean;
  animations: boolean;
  displayMode: 'STANDARD' | 'PRESENTATION';
  [key: string]: unknown;
};
export type GameSessionView = {
  sessionId: string;
  state: string;
  stateVersion: number;
  code: string;
  settings: GameSettings;
  timing: {
    serverNow: string;
    questionEndsAt: string | null;
    phaseEndsAt: string | null;
  };
  [key: string]: unknown;
};
export type GameResults = {
  sessionId: string;
  state: string;
  [key: string]: unknown;
};
export type GameRealtimeSignal = { event: string; stateVersion: number };
