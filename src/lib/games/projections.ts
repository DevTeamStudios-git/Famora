// Role-specific views of a live game. The server builds these; nothing else
// ever leaves it. Correct answers appear only from ANSWER_REVEAL onward,
// other players' scores only on leaderboards, and the mapping between a real
// member and a randomized game name only in the host/moderator view.

import type { ParticipantStatus, QuestionType, SessionState } from "@/lib/games/constants";
import type { GameSettings, ParticipantSettings } from "@/lib/games/settings";

import type { AvatarConfig } from "@/lib/games/avatar";

export type PlayerCard = {
  participantId: string;
  /** Game name in RANDOM mode, otherwise the public Famora display name. */
  name: string;
  avatarToken: string;
  /** The player's custom character for this game (a frozen snapshot). */
  avatar: AvatarConfig | null;
  /** Real avatar only in FAMILY name mode. */
  avatarPath: string | null;
  /** DISCONNECTED is derived from inactivity; the player keeps their place. */
  status: ParticipantStatus;
  isYou: boolean;
};

export type StandingRow = PlayerCard & {
  rank: number;
  tied: boolean;
  change: number | null;
  score: number;
  correctCount: number;
  streak: number;
};

export type QuestionView = {
  sessionQuestionId: string;
  index: number;
  total: number;
  type: QuestionType;
  prompt: string;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  options: { id: string; label: string; text: string }[];
};

export type RevealView = {
  correctOptionIds: string[];
  explanation: string | null;
  /** Count of selections per option id. */
  distribution: Record<string, number>;
  answeredCount: number;
  correctCount: number;
};

export type TimingView = {
  /** Server time when the view was built; clients derive their clock offset. */
  serverNow: string;
  questionStartedAt: string | null;
  questionEndsAt: string | null;
  phaseEndsAt: string | null;
  pausedAt: string | null;
};

export type MyResult =
  | { status: "CORRECT" | "INCORRECT"; points: number }
  | { status: "UNANSWERED"; points: 0 };

type SessionBase = {
  sessionId: string;
  code: string;
  quizTitle: string;
  state: SessionState;
  stateVersion: number;
  hostName: string;
  language: GameSettings["language"];
  questionCount: number;
  playerCount: number;
  answeredCount: number;
  players: PlayerCard[];
  timing: TimingView;
  question: QuestionView | null;
  reveal: RevealView | null;
  standings: StandingRow[] | null;
  /** Lobby state everyone may see: whether new players can still join. */
  lobby: { locked: boolean; maxPlayers: number; avatarsEnabled: boolean };
};

export type ParticipantView = SessionBase & {
  role: "PARTICIPANT";
  settings: ParticipantSettings;
  canTakeOverHost: boolean;
  me: {
    participantId: string;
    name: string;
    avatarToken: string;
    avatar: AvatarConfig | null;
    /** True while the player may still change their character (lobby only). */
    avatarEditable: boolean;
    score: number;
    streak: number;
    rank: number | null;
    /** Locked selection for the current question, if submitted. */
    submittedOptionIds: string[] | null;
    /** Result of the current question once revealed. */
    lastResult: MyResult | null;
  };
};

export type HostView = SessionBase & {
  role: "HOST";
  /** False for a moderator watching someone else's game. */
  isHost: boolean;
  settings: GameSettings;
  /** Host/moderator-only identity mapping for randomized names. */
  identities: { participantId: string; memberName: string; gameName: string | null }[];
};

export type SessionView = ParticipantView | HostView;

export type PlayerStats = {
  score: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracy: number;
  averageResponseMs: number | null;
  bestStreak: number;
};

export type ResultsView = {
  sessionId: string;
  quizId: string | null;
  quizTitle: string;
  state: "COMPLETED" | "CANCELLED";
  completedAt: string | null;
  hostName: string;
  isHost: boolean;
  questionCount: number;
  standings: (StandingRow & { stats: PlayerStats })[];
  winners: string[];
  me: (StandingRow & { stats: PlayerStats }) | null;
  questions: {
    index: number;
    prompt: string;
    type: QuestionType;
    correctAnswers: string[];
    explanation: string | null;
    answeredCount: number;
    correctCount: number;
    myAnswer: { optionTexts: string[]; status: MyResult["status"]; points: number } | null;
  }[];
};
