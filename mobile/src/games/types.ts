// Quizora views as the server sends them (mirrors src/lib/games/projections.ts
// on the web). The server decides what each role may see; the app only
// renders it.
import type { AvatarConfig } from '../avatar';
import type { MapPoint, SlideContent, SlideState, SlideType } from '../builder';

export type SessionState =
  | 'LOBBY'
  | 'PRESENTING'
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
  /** "Question 3 of 10": scored slides only; null for the others. */
  number: number | null;
  type: SlideType;
  prompt: string;
  description: string | null;
  content: SlideContent;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  options: {
    id: string;
    label: string;
    text: string;
    description: string | null;
    hasImage: boolean;
  }[];
};

export type RevealView = {
  correctOptionIds: string[];
  explanation: string | null;
  distribution: Record<string, number>;
  answeredCount: number;
  correctCount: number;
  /** Who chose what in a named poll (host only). */
  voters: Record<string, string[]> | null;
  /** Map pin slides: the right spot and where everyone tapped, unnamed. */
  pin?: {
    target: MapPoint;
    radius: number;
    aspect: number;
    pins: (MapPoint & { inside: boolean; isYou: boolean })[];
  } | null;
};

/** Links to the live slide's pictures and video. */
export type SlideMedia = {
  url: string | null;
  videoUrl: string | null;
  optionUrls: Record<string, string>;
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
  animations?: boolean;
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
  slideCount: number;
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
  slideState: SlideState;
  reveal: RevealView | null;
  standings: StandingRow[] | null;
  lobby: { locked: boolean; maxPlayers: number; avatarsEnabled: boolean };
  settings: PlaySettings;
};

export type MyResult =
  | { status: 'CORRECT' | 'INCORRECT'; points: number }
  | { status: 'UNANSWERED' | 'VOTED'; points: 0 };

export type ParticipantView = SessionBase & {
  role: 'PARTICIPANT';
  canTakeOverHost: boolean;
  me: {
    participantId: string;
    name: string;
    avatarToken: string;
    avatar: AvatarConfig | null;
    avatarEditable: boolean;
    /** The name they chose instead of their family name, if any. */
    chosenName?: string | null;
    score: number;
    streak: number;
    rank: number | null;
    submittedOptionIds: string[] | null;
    submittedPin?: MapPoint | null;
    lastResult: MyResult | null;
  };
};

export type HostView = SessionBase & {
  role: 'HOST';
  isHost: boolean;
  canGoBack: boolean;
  leaderboardNext: boolean;
  liveVotes: Record<string, number> | null;
  identities: {
    participantId: string;
    memberName: string;
    gameName: string | null;
  }[];
  /** People the host took out, who may be let back in. */
  removed?: { participantId: string; memberName: string }[];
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
  /** Who was behind each name. Host only. */
  identities?: { participantId: string; memberName: string }[] | null;
  me: (StandingRow & { stats: PlayerStats }) | null;
  polls: {
    index: number;
    prompt: string;
    answeredCount: number;
    options: { text: string; votes: number }[];
  }[];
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
    | 'not_found'
    | 'removed'
    | 'blocked';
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
