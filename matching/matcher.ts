/**
 * Priority Greedy matching across several sponsorships. Pure: no database, same input = same result.
 *
 * Pairs are taken by rank (all #1s, then all #2s, ...), not by raw TOPSIS score: a score is relative
 * to its own applicant pool and criteria, so scores of different sponsorships cannot be compared.
 */

export type MatchCandidate = {
  sponsorshipId: string;
  studentId: string;
  applicationId: string;
  rank: number;
  /** null = not filled in; loses an income tie. */
  familyIncome: number | null;
  appliedAt: Date;
};

export type MatchGrant = { sponsorshipId: string; seats: number; allowance: number };

export type MatchOutcome = "AWARDED" | "WAITLISTED" | "CONFLICT_SKIPPED";

export type Match = MatchCandidate & {
  outcome: MatchOutcome;
  /** 1-based, only when WAITLISTED. */
  waitlistPosition: number | null;
  /** The last seats went to some applicants of this rank and not to others. */
  tieBroken: boolean;
};

/** `holders` are students who already hold an award in one of these sponsorships. */
export const matchPriorityGreedy = (
  candidates: MatchCandidate[],
  grants: MatchGrant[],
  holders: Set<string> = new Set(),
): Match[] => {
  const grantById = new Map(grants.map((g) => [g.sponsorshipId, g]));
  const seatsLeft = new Map(grants.map((g) => [g.sponsorshipId, g.seats]));
  const allowance = (c: MatchCandidate) => grantById.get(c.sponsorshipId).allowance;
  const income = (c: MatchCandidate) => c.familyIncome ?? Infinity;
  // Infinity - Infinity is NaN, so compare instead of subtracting.
  const compare = (a: number | string, b: number | string) => (a < b ? -1 : a > b ? 1 : 0);

  const ordered: Match[] = [...candidates]
    .sort(
      (a, b) =>
        compare(a.rank, b.rank) ||
        compare(income(a), income(b)) ||
        // Only decides between two grants of one student: within a grant it is always equal.
        compare(allowance(b), allowance(a)) ||
        compare(a.appliedAt.getTime(), b.appliedAt.getTime()) ||
        compare(a.applicationId, b.applicationId),
    )
    .map((c) => ({ ...c, outcome: "WAITLISTED", waitlistPosition: null, tieBroken: false }));

  const winners = new Set(holders);
  for (const match of ordered) {
    if (winners.has(match.studentId)) continue;
    const left = seatsLeft.get(match.sponsorshipId);
    if (left <= 0) continue;
    match.outcome = "AWARDED";
    seatsLeft.set(match.sponsorshipId, left - 1);
    winners.add(match.studentId);
  }

  // Decided only now: a student waitlisted early may have won another grant at a later rank.
  const waitlisted = new Map<string, number>();
  for (const match of ordered) {
    if (match.outcome === "AWARDED") continue;
    if (winners.has(match.studentId)) {
      match.outcome = "CONFLICT_SKIPPED";
      continue;
    }
    match.waitlistPosition = (waitlisted.get(match.sponsorshipId) ?? 0) + 1;
    waitlisted.set(match.sponsorshipId, match.waitlistPosition);
  }

  const outcomesByRank = new Map<string, Set<MatchOutcome>>();
  const rankKey = (m: Match) => `${m.sponsorshipId}:${m.rank}`;
  for (const m of ordered) {
    outcomesByRank.set(rankKey(m), (outcomesByRank.get(rankKey(m)) ?? new Set()).add(m.outcome));
  }
  for (const m of ordered) {
    const outcomes = outcomesByRank.get(rankKey(m));
    m.tieBroken = m.outcome !== "CONFLICT_SKIPPED" && outcomes.has("AWARDED") && outcomes.has("WAITLISTED");
  }
  return ordered;
};
