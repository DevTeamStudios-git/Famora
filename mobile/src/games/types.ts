// Quizora views as the server sends them (mirrors src/lib/games/projections.ts
// on the web). The server decides what each role may see; the app only
// renders it.
import type { AvatarConfig } from '../avatar';

export type SessionState =
  | 'LOBBY'
  | 'QUESTION_ACTIVE'
  | 'ANSWER_REVEAL'
  | 'LEADERBOARD'
  | 'COMPLETED'
  | 'CANCELLED';

export type PlayerCard = {
  participantId: string;
  name: string;
  avatarToken: string;
  avatar: AvatarConfig | null;
  avatarPath: string | null;
  status: 'ACTIVE' | 'DISCONNECTED' | 'LEFT';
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
  type: 'SINGLE_CHOICE' | 'MULTIPLE_SELECT' | 'TRUE_FALSE';
  prompt: string;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  options: { id: string; label: string; text: string }[];
};

export type RevealView = {
  correctOptionIds: string[];
  explanation: string | null;
  distribution: Record<string, number>;
  answeredCount: number;
  correctCount: number;
};

export type PlaySettings = {
  nameMode: 'RANDOM' | 'FAMILY';
  language: string;
  maxPlayers: number;
  minPlayers?: number;
  allowPause?: boolean;
  revealMode?: 'AUTO' | 'MANUAL';
  avatarsEnabled?: boolean;
  useSavedAvatars?: boolean;
  autoLockOnStart?: boolean;
  [key: string]: unknown;
};

type SessionBase = {
  sessionId: string;
  code: string;
  quizTitle: string;
  state: SessionState;
  stateVersion: number;
  hostName: string;
  language: string;
  questionCount: number;
  playerCount: number;
  answeredCount: number;
  players: PlayerCard[];
  timing: {
    serverNow: string;
    questionStartedAt: string | null;
    questionEndsAt: string | null;
    phaseEndsAt: string | null;
    pausedAt: string | null;
  };
  question: QuestionView | null;
  reveal: RevealView | null;
  standings: StandingRow[] | null;
  lobby: { locked: boolean; maxPlayers: number; avatarsEnabled: boolean };
  settings: PlaySettings;
};

export type MyResult =
  | { status: 'CORRECT' | 'INCORRECT'; points: number }
  | { status: 'UNANSWERED'; points: 0 };

export type ParticipantView = SessionBase & {
  role: 'PARTICIPANT';
  canTakeOverHost: boolean;
  me: {
    participantId: string;
    name: string;
    avatarToken: string;
    avatar: AvatarConfig | null;
    avatarEditable: boolean;
    score: number;
    streak: number;
    rank: number | null;
    submittedOptionIds: string[] | null;
    lastResult: MyResult | null;
  };
};

export type HostView = SessionBase & {
  role: 'HOST';
  isHost: boolean;
  identities: {
    participantId: string;
    memberName: string;
    gameName: string | null;
  }[];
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
  quizTitle: string;
  state: 'COMPLETED' | 'CANCELLED';
  hostName: string;
  isHost: boolean;
  questionCount: number;
  standings: (StandingRow & { stats: PlayerStats })[];
  winners: string[];
  me: (StandingRow & { stats: PlayerStats }) | null;
};

export type CodeCheck = {
  status:
    | 'open'
    | 'joined'
    | 'host'
    | 'locked'
    | 'full'
    | 'started'
    | 'finished'
    | 'not_found';
  game: {
    sessionId: string;
    quizTitle: string;
    hostName: string;
    nameMode: 'RANDOM' | 'FAMILY';
    avatarsEnabled: boolean;
    savedAvatarAllowed: boolean;
    playerCount: number;
    maxPlayers: number;
  } | null;
};

export type ActiveGame = {
  sessionId: string;
  quizTitle: string;
  code: string;
  state: string;
  role: 'HOST' | 'PARTICIPANT';
};

export type RecentGame = {
  sessionId: string;
  quizTitle: string;
  completedAt: string;
  playerCount: number;
  winnerNames: string[];
};
