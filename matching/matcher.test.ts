import { Match, MatchCandidate, MatchGrant, matchPriorityGreedy } from './matcher';

const c = (sponsorshipId: string, studentId: string, rank: number, over: Partial<MatchCandidate> = {}): MatchCandidate => ({
  sponsorshipId, studentId, rank, applicationId: `${sponsorshipId}-${studentId}`, familyIncome: 100, appliedAt: new Date('2026-01-01'), ...over,
});
const g = (sponsorshipId: string, seats: number, allowance = 1000): MatchGrant => ({ sponsorshipId, seats, allowance });
const show = (ms: Match[]) =>
  Object.fromEntries(ms.map((m) => [`${m.sponsorshipId}:${m.studentId}`, m.waitlistPosition ? `${m.outcome}#${m.waitlistPosition}` : m.outcome]));

// The worked example in docs/MULTI_MATCHING_PLAN.md.
const EXAMPLE = [
  c('A', 'Ana', 1), c('A', 'Ben', 2), c('A', 'Carl', 3), c('A', 'Dina', 4),
  c('B', 'Carl', 1), c('B', 'Ana', 2), c('B', 'Dina', 3),
];

describe('matchPriorityGreedy', () => {
  it('solves the worked example', () => {
    expect(show(matchPriorityGreedy(EXAMPLE, [g('A', 2), g('B', 1)]))).toEqual({
      'A:Ana': 'AWARDED', 'A:Ben': 'AWARDED', 'A:Carl': 'CONFLICT_SKIPPED', 'A:Dina': 'WAITLISTED#1',
      'B:Carl': 'AWARDED', 'B:Ana': 'CONFLICT_SKIPPED', 'B:Dina': 'WAITLISTED#1',
    });
  });

  it('marks an early waitlist as conflict-skipped when the student wins another grant later', () => {
    const result = matchPriorityGreedy([c('A', 'X', 1), c('A', 'Y', 2), c('A', 'Z', 3), c('B', 'Y', 5)], [g('A', 1), g('B', 1)]);
    expect(show(result)).toEqual({ 'A:X': 'AWARDED', 'A:Y': 'CONFLICT_SKIPPED', 'A:Z': 'WAITLISTED#1', 'B:Y': 'AWARDED' });
  });

  it('breaks a tie for the last seat by income, then by date, then by application', () => {
    const tie = (x: Partial<MatchCandidate>, y: Partial<MatchCandidate>) =>
      matchPriorityGreedy([c('A', 'X', 1, x), c('A', 'Y', 1, y)], [g('A', 1)]);

    expect(show(tie({ familyIncome: 200 }, { familyIncome: 100, appliedAt: new Date('2026-05-01') }))['A:Y']).toBe('AWARDED');
    expect(show(tie({ familyIncome: null }, { familyIncome: 999999 }))['A:Y']).toBe('AWARDED');
    expect(show(tie({ familyIncome: null, appliedAt: new Date('2026-02-01') }, { familyIncome: null }))['A:Y']).toBe('AWARDED');
    expect(show(tie({}, {}))['A:X']).toBe('AWARDED');
    expect(tie({}, {}).map((m) => m.tieBroken)).toEqual([true, true]);
  });

  it('does not call it tie-broken when everyone with that rank got a seat', () => {
    const result = matchPriorityGreedy([c('A', 'X', 1), c('A', 'Y', 1), c('A', 'Z', 3)], [g('A', 2)]);
    expect(result.some((m) => m.tieBroken)).toBe(false);
  });

  it('gives the higher allowance to a student with the same rank in two grants', () => {
    const result = matchPriorityGreedy([c('A', 'X', 1), c('B', 'X', 1, { appliedAt: new Date('2026-09-01') })], [g('A', 1, 500), g('B', 1, 900)]);
    expect(show(result)).toEqual({ 'A:X': 'CONFLICT_SKIPPED', 'B:X': 'AWARDED' });
  });

  it('gives nothing to a student who already holds one of these grants', () => {
    expect(show(matchPriorityGreedy([c('A', 'X', 1), c('A', 'Y', 2)], [g('A', 1)], new Set(['X']))))
      .toEqual({ 'A:X': 'CONFLICT_SKIPPED', 'A:Y': 'AWARDED' });
  });

  it('holds its rules on many random inputs, whatever the input order', () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const grants = ['A', 'B', 'C'].map((id) => g(id, rand(6), 1000 + rand(3) * 500));
      const candidates = grants.flatMap(({ sponsorshipId }) =>
        Array.from({ length: 20 }, (_, i) => i).filter(() => rand(3) > 0)
          .map((i) => c(sponsorshipId, `S${i}`, 1 + rand(12), { familyIncome: rand(4) ? rand(5) * 100 : null, appliedAt: new Date(rand(3) * 1e6) })));
      const result = matchPriorityGreedy(candidates, grants);
      const shuffled = candidates.map((x) => ({ x, k: rand(1e6) })).sort((a, b) => a.k - b.k).map(({ x }) => x);

      expect(show(matchPriorityGreedy(shuffled, grants))).toEqual(show(result));
      const awarded = result.filter((m) => m.outcome === 'AWARDED');
      expect(new Set(awarded.map((m) => m.studentId)).size).toBe(awarded.length);
      for (const grant of grants) {
        const own = result.filter((m) => m.sponsorshipId === grant.sponsorshipId);
        const won = own.filter((m) => m.outcome === 'AWARDED');
        const waiting = own.filter((m) => m.outcome === 'WAITLISTED');
        expect(won.length).toBeLessThanOrEqual(grant.seats);
        // Nobody waits while a seat is free, and nobody waiting outranks a winner of that grant.
        if (waiting.length) expect(won.length).toBe(grant.seats);
        for (const w of waiting) for (const a of won) expect(a.rank).toBeLessThanOrEqual(w.rank);
      }
    }
  });
});
