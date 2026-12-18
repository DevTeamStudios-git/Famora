// Ranking with ties. Order: total points (desc) → correct answers (desc) →
// cumulative response time (asc). Participants equal on all three share a
// rank, and the next rank skips accordingly (1, 1, 3).

export type RankInput = {
  id: string;
  score: number;
  correctCount: number;
  totalResponseMs: number;
  /** Rank at the previous leaderboard, if any. */
  previousRank?: number | null;
};

export type Ranked<T extends RankInput> = T & {
  rank: number;
  tied: boolean;
  /** Positive = moved up, negative = moved down, null = no previous rank. */
  change: number | null;
};

export function compareStandings(a: RankInput, b: RankInput): number {
  return (
    b.score - a.score ||
    b.correctCount - a.correctCount ||
    a.totalResponseMs - b.totalResponseMs
  );
}

export function rankParticipants<T extends RankInput>(participants: readonly T[]): Ranked<T>[] {
  // Stable secondary order by id keeps equal rows from shuffling between renders.
  const sorted = [...participants].sort(
    (a, b) => compareStandings(a, b) || a.id.localeCompare(b.id),
  );
  const ranks: number[] = [];
  sorted.forEach((p, i) => {
    ranks[i] = i > 0 && compareStandings(sorted[i - 1], p) === 0 ? ranks[i - 1] : i + 1;
  });
  return sorted.map((p, i) => ({
    ...p,
    rank: ranks[i],
    tied:
      (i > 0 && ranks[i - 1] === ranks[i]) ||
      (i < sorted.length - 1 && ranks[i + 1] === ranks[i]),
    change: p.previousRank == null ? null : p.previousRank - ranks[i],
  }));
}

/** The first-place participants (more than one when tied). */
export function winners<T extends RankInput>(ranked: readonly Ranked<T>[]): Ranked<T>[] {
  return ranked.filter((p) => p.rank === 1);
}
