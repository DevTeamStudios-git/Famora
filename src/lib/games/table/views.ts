// What the server sends each viewer. Hidden information (another player's
// cards, the deck) never has a field here.
import type { ReactionKey, TableGame } from "./limits";

export type TableStatus = "LOBBY" | "ACTIVE" | "FINISHED" | "CANCELLED";
export type SeatOutcome = "WIN" | "LOSS" | "DRAW";

/**
 * PLAYER sits at the table. VISITOR found the lobby and may take a seat.
 * SPECTATOR watches. MODERATOR may only close the table and sees no game.
 */
export type TableRole = "PLAYER" | "VISITOR" | "SPECTATOR" | "MODERATOR";

export type TableSeat = {
  id: string;
  seat: number;
  name: string;
  /** A Quizora character's option IDs; parse it before drawing. */
  avatar: unknown;
  imageUrl: string | null;
  isYou: boolean;
  isHost: boolean;
  ready: boolean;
  /** Has the table open right now. */
  connected: boolean;
  /** Left while the game was running. */
  left: boolean;
  score: number;
  outcome: SeatOutcome | null;
  reaction: { key: ReactionKey; at: string } | null;
};

export type StartBlock = "NEED_PLAYERS" | "NOT_READY" | null;

export type TableView = {
  tableId: string;
  game: TableGame;
  status: TableStatus;
  /** Goes up with every change to the game; send it back with a move. */
  stateVersion: number;
  serverNow: string;
  /** Only for people at the table, to share with the family. */
  code: string | null;
  role: TableRole;
  /** The viewer's own seat number. */
  seat: number | null;
  isHost: boolean;
  canHost: boolean;
  canClose: boolean;
  invited: boolean;
  maxSeats: number;
  allowSpectators: boolean;
  /** Everyone has a made-up name; otherwise players may choose their own. */
  randomNames: boolean;
  settings: unknown;
  seats: TableSeat[];
  /** Who is behind each name. Host only; null for everyone else. */
  identities: { seatId: string; memberName: string }[] | null;
  /** Who was asked to come and has not sat down. Host only. */
  invitations: { name: string; status: "PENDING" | "DECLINED" }[];
  startBlock: StartBlock;
  turnSeats: number[];
  deadlineAt: string | null;
  /** The game itself as this viewer may see it; each game has its own shape. */
  board: unknown;
  result: { reason: string; winners: number[] } | null;
  rematchId: string | null;
};

export type HubTable = {
  tableId: string;
  game: TableGame;
  status: TableStatus;
  yourTurn: boolean;
  /** The other players' names. */
  others: string[];
};
/** A finished game, to look back at. */
export type FinishedTable = {
  tableId: string;
  players: string[];
  /** Empty after a draw. */
  winners: string[];
  finishedAt: string;
};
/** One line of the family's history, for any game. */
export type HistoryGame = {
  id: string;
  game: "QUIZORA" | TableGame;
  /** A quiz's title; other games are named by their players. */
  title: string | null;
  players: string[];
  playerCount: number;
  /** Empty after a draw, or when nobody answered. */
  winners: string[];
  finishedAt: string;
};
export type LeaderboardRow = {
  memberId: string;
  name: string;
  avatar: unknown;
  imageUrl: string | null;
  isYou: boolean;
  rank: number;
  played: number;
  wins: number;
  draws: number;
};
export type HistoryView = {
  /** Games the family has switched on, to filter by. */
  games: ("QUIZORA" | TableGame)[];
  /** The filter in use, or null for every game. */
  game: "QUIZORA" | TableGame | null;
  items: HistoryGame[];
  /** Ask with this to get older games; null at the end. */
  nextBefore: number | null;
  /** Null when only older games were asked for. */
  leaderboard: LeaderboardRow[] | null;
};
/** One game's own page. */
export type GameHome = {
  game: TableGame;
  canPlay: boolean;
  canHost: boolean;
  tables: HubTable[];
  invitations: HubInvitation[];
  watch: HubTable[];
  finished: FinishedTable[];
};
export type HubInvitation = {
  tableId: string;
  game: TableGame;
  from: string | null;
  players: number;
  maxSeats: number;
};
export type HubQuiz = {
  sessionId: string;
  quizTitle: string;
  code: string;
  state: string;
  role: "HOST" | "PARTICIPANT";
};
export type HubGame = { game: "QUIZORA" | TableGame; playable: boolean };

export type HubView = {
  /** Games the family has switched on. */
  games: HubGame[];
  canPlay: boolean;
  canHost: boolean;
  quizzes: HubQuiz[];
  tables: HubTable[];
  invitations: HubInvitation[];
  watch: HubTable[];
};

export type Invitee = {
  memberId: string;
  name: string;
  avatar: unknown;
  imageUrl: string | null;
  state: "FREE" | "INVITED" | "SEATED";
};

/** Someone who can't come into this host's games. */
export type BlockedPlayer = { memberId: string; name: string };

export type EnterTarget = { kind: "QUIZ"; code: string } | { kind: "TABLE"; tableId: string };
