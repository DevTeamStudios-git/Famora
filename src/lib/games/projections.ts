// Role-specific views of a live game. The server builds these; nothing else
// ever leaves it. Correct answers appear only from ANSWER_REVEAL onward,
// other players' scores only on leaderboards, and the mapping between a real
// member and a randomized game name only in the host/moderator view.

import type { MapPoint, SlideContent, SlideState, SlideType } from "@/lib/games/builder/slides";
import type { ParticipantStatus, SessionState } from "@/lib/games/constants";
import type { GameSettings, ParticipantSettings } from "@/lib/games/settings";

import type { AvatarConfig } from "@/lib/games/avatar";

export type PlayerCard = {
  participantId: string;
  /** A random or chosen game name, otherwise the public Famora display name. */
  name: string;
  avatarToken: string;
  /** The player's custom character for this game (a frozen snapshot). */
  avatar: AvatarConfig | null;
  /** Real avatar only for someone playing under their family name. */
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

/** The slide on screen (a question, or any other type). */
export type QuestionView = {
  sessionQuestionId: string;
  /** Place among all the slides, and how many there are. */
  index: number;
  total: number;
  /** "Question 3 of 10": counts scored slides only; null for the others. */
  number: number | null;
  type: SlideType;
  prompt: string;
  description: string | null;
  content: SlideContent;
  imagePath: string | null;
  timeLimitSeconds: number;
  points: number;
  /** A puzzle's pieces come scrambled; nothing here hints at the order. */
  options: { id: string; label: string; text: string; description: string | null; hasImage: boolean }[];
};

export type RevealView = {
  /** Right answers; for a puzzle, every piece in the right order. */
  correctOptionIds: string[];
  explanation: string | null;
  /** Count of selections per option id. */
  distribution: Record<string, number>;
  answeredCount: number;
  correctCount: number;
  /** Who chose what in a named poll. Host only; null otherwise. */
  voters: Record<string, string[]> | null;
  /** Map pin slides: the right spot and where everyone tapped, unnamed. */
  pin: PinReveal | null;
};

export type PinReveal = {
  target: MapPoint;
  /** Fraction of the picture's width. */
  radius: number;
  /** The picture's width / height. */
  aspect: number;
  pins: (MapPoint & { inside: boolean; isYou: boolean })[];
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
  | { status: "UNANSWERED"; points: 0 }
  /** A poll: taken part, nothing to win or lose. */
  | { status: "VOTED"; points: 0 };

type SessionBase = {
  sessionId: string;
  code: string;
  quizTitle: string;
  state: SessionState;
  stateVersion: number;
  hostName: string;
  language: GameSettings["language"];
  /** Scored slides in this game. */
  questionCount: number;
  /** All slides in this game. */
  slideCount: number;
  playerCount: number;
  answeredCount: number;
  players: PlayerCard[];
  timing: TimingView;
  question: QuestionView | null;
  /** What the host did on this slide: video playback, caption, podium. */
  slideState: SlideState;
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
    /** The name they chose instead of their family name, if any. */
    chosenName: string | null;
    score: number;
    streak: number;
    rank: number | null;
    /** Locked selection for the current question, if submitted. */
    submittedOptionIds: string[] | null;
    /** Where they put their pin on a map pin slide, if they did. */
    submittedPin: MapPoint | null;
    /** Result of the current question once revealed. */
    lastResult: MyResult | null;
  };
};

export type HostView = SessionBase & {
  role: "HOST";
  /** False for a moderator watching someone else's game. */
  isHost: boolean;
  settings: GameSettings;
  /** The slide before this one is a presentation slide too. */
  canGoBack: boolean;
  /** Moving on from here shows the ranking before the next slide. */
  leaderboardNext: boolean;
  /** Votes so far, while a poll with live results is open. */
  liveVotes: Record<string, number> | null;
  /** Host/moderator-only: who is behind each random or chosen name. */
  identities: { participantId: string; memberName: string; gameName: string | null }[];
  /** People the host took out, who may be let back in. */
  removed: { participantId: string; memberName: string }[];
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
  /** Who was behind each random or chosen name. Host only. */
  identities: { participantId: string; memberName: string }[] | null;
  me: (StandingRow & { stats: PlayerStats }) | null;
  questions: {
    index: number;
    prompt: string;
    type: SlideType;
    correctAnswers: string[];
    explanation: string | null;
    answeredCount: number;
    correctCount: number;
    myAnswer: { optionTexts: string[]; status: MyResult["status"]; points: number } | null;
    /** Map pin slides only: the picture, the right spot and the viewer's pin. */
    pin: { imagePath: string | null; imageUrl: string | null; target: MapPoint; radius: number; aspect: number; mine: MapPoint | null } | null;
  }[];
  /** Polls held during the game, totals only. */
  polls: { index: number; prompt: string; answeredCount: number; options: { text: string; votes: number }[] }[];
};
