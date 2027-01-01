// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import { validateUpdateCriterionPayload } from '../middleware/validation';
import { buildPairwiseMatrix, calculateConsistency, missingPairs, topsis } from '../utils/ranking';
import { computeRanking, finalizeRanking } from './service';
import { uuidToBinary } from '../utils';
const app = require('../app').default;

const { __mockPrisma } = require('@prisma/client');

const USER_ID = '11111111-2222-4333-8444-555555555555';
const SPONSORSHIP_ID = '22222222-3333-4444-8555-666666666666';
const STUDENT_1 = '33333333-4444-4555-8666-777777777771';
const STUDENT_2 = '33333333-4444-4555-8666-777777777772';
const CRIT = {
  gwa: '44444444-5555-4666-8777-888888888881',
  income: '44444444-5555-4666-8777-888888888882',
  essay: '44444444-5555-4666-8777-888888888883',
};
const token = jwt.sign({ email: 'coord@example.com', userId: USER_ID }, process.env.SECRET_KEY as string, { expiresIn: '1h' });
const authed = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const pair = (a: string, b: string, value: number) => ({ criteriaNameA: a, criteriaNameB: b, value });

// ---------------------------------------------------------------------------
// AHP consistency
// ---------------------------------------------------------------------------

describe('calculateConsistency', () => {
  it('gives CR 0 for a perfectly consistent matrix (lambda_max = n)', () => {
    // a/b = 2, b/c = 2, a/c = 4: fully transitive.
    const names = ['a', 'b', 'c'];
    const result = calculateConsistency(buildPairwiseMatrix(names, [pair('a', 'b', 2), pair('b', 'c', 2), pair('a', 'c', 4)]), names);

    expect(result.lambdaMax).toBeCloseTo(3, 10);
    expect(result.cr).toBeCloseTo(0, 10);
    expect(result.isConsistent).toBe(true);
    expect(result.weights.map((w) => Number(w.toFixed(4)))).toEqual([0.5714, 0.2857, 0.1429]);
  });

  it('flags a circular preference (a > b > c > a) and names the worst pair', () => {
    const names = ['a', 'b', 'c'];
    const result = calculateConsistency(buildPairwiseMatrix(names, [pair('a', 'b', 9), pair('b', 'c', 9), pair('c', 'a', 9)]), names);

    expect(result.cr).toBeGreaterThan(0.1);
    expect(result.isConsistent).toBe(false);
    expect(result.worstPair).not.toBeNull();
  });

  it('matches the textbook CI/RI definition on a mildly inconsistent 4x4 matrix', () => {
    const names = ['a', 'b', 'c', 'd'];
    const pairs = [pair('a', 'b', 4), pair('c', 'a', 4), pair('a', 'd', 3), pair('c', 'b', 6), pair('b', 'd', 2), pair('c', 'd', 5)];
    const result = calculateConsistency(buildPairwiseMatrix(names, pairs), names);

    expect(result.ri).toBe(0.9);
    expect(result.ci).toBeCloseTo((result.lambdaMax - 4) / 3, 12);
    expect(result.cr).toBeCloseTo(result.ci / 0.9, 12);
    expect(result.isConsistent).toBe(true);
  });

  it('treats two criteria as always consistent', () => {
    const result = calculateConsistency(buildPairwiseMatrix(['a', 'b'], [pair('a', 'b', 7)]), ['a', 'b']);
    expect(result.cr).toBe(0);
    expect(result.worstPair).toBeNull();
  });

  it('lists pairs that were not compared', () => {
    expect(missingPairs(['a', 'b', 'c'], [pair('a', 'b', 1), pair('c', 'b', 3)])).toEqual([['a', 'c']]);
  });
});

// ---------------------------------------------------------------------------
// TOPSIS breakdown
// ---------------------------------------------------------------------------

describe('topsis', () => {
  const applicants = [
    { id: 's1', name: 'A', gwa: 1.25, income: 5000 },
    { id: 's2', name: 'B', gwa: 2.5, income: 20000 },
    { id: 's3', name: 'C', gwa: 1.25, income: 5000 },
  ];
  // Both are cost criteria: lower GWA (college) and lower income are better.
  const rows = topsis(applicants, ['gwa', 'income'], [false, false], [0.6, 0.4]);

  it('ranks the better applicants first, sharing a rank on a tie', () => {
    expect(rows.map((r) => [r.name, r.rank])).toEqual([['A', 1], ['C', 1], ['B', 3]]);
  });

  it('returns distances and a closeness score consistent with them', () => {
    for (const r of rows) {
      expect(r.score).toBeCloseTo(r.sMinus! / (r.sPlus! + r.sMinus!), 12);
    }
    expect(rows[0].sPlus).toBeCloseTo(0, 12);
    expect(rows[2].sMinus).toBeCloseTo(0, 12);
  });

  it('shows raw, normalized and weighted values per criterion', () => {
    const b = rows.find((r) => r.name === 'B')!.breakdown!;
    const norm = 2.5 / Math.sqrt(1.25 ** 2 + 2.5 ** 2 + 1.25 ** 2);
    expect(b.gwa.raw).toBe(2.5);
    expect(b.gwa.normalized).toBeCloseTo(norm, 12);
    expect(b.gwa.weighted).toBeCloseTo(norm * 0.6, 12);
  });

  it('scores a lone applicant as 1', () => {
    const [only] = topsis([applicants[0]], ['gwa', 'income'], [false, false], [0.6, 0.4]);
    expect(only.score).toBe(1);
    expect(only.rank).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Saving criteria: incomplete or inconsistent comparisons are refused
// ---------------------------------------------------------------------------

describe('criteria save validation', () => {
  const criterion = (name: string) => ({ label: name, name, dataSource: 'CUSTOM_INPUT', preference: 'MAX' });
  const pairwiseErrors = async (pairwise: any[]) => {
    const req: any = {
      body: { criteria: ['a', 'b', 'c'].map(criterion), pairwise }, params: {}, query: {}, headers: {}, cookies: {},
    };
    for (const chain of validateUpdateCriterionPayload as any[]) if (typeof chain.run === 'function') await chain.run(req);
    return validationResult(req).array().filter((e: any) => e.path === 'pairwise').map((e: any) => e.msg);
  };

  it('accepts a complete, consistent set', async () => {
    expect(await pairwiseErrors([pair('a', 'b', 2), pair('b', 'c', 2), pair('a', 'c', 4)])).toEqual([]);
  });

  it('refuses inconsistent comparisons, quoting the CR and the pair to review', async () => {
    const [msg] = await pairwiseErrors([pair('a', 'b', 9), pair('b', 'c', 9), pair('c', 'a', 9)]);
    expect(msg).toMatch(/The comparisons are inconsistent \(CR = \d+\.\d\d; it must be 0\.10 or less\)/);
    expect(msg).toMatch(/Start by reviewing "[abc]" vs "[abc]"/);
  });

  it('refuses a missing comparison and names it', async () => {
    const [msg] = await pairwiseErrors([pair('a', 'b', 2), pair('b', 'c', 2)]);
    expect(msg).toContain('Missing: "a" vs "c"');
  });

  it('refuses the same pair given twice', async () => {
    const [msg] = await pairwiseErrors([pair('a', 'b', 2), pair('b', 'a', 3), pair('b', 'c', 2), pair('a', 'c', 4)]);
    expect(msg).toContain('Every pair of criteria must be compared exactly once');
  });
});

// ---------------------------------------------------------------------------
// computeRanking (Prisma mocked)
// ---------------------------------------------------------------------------

const criterionRow = (id: string, name: string, preference: 'MIN' | 'MAX') => ({
  id: uuidToBinary(id), name, label: name.toUpperCase(), data_source: 'CUSTOM_INPUT', formula_type: null, preference,
});
const pairwiseRow = (a: ReturnType<typeof criterionRow>, b: ReturnType<typeof criterionRow>, value: number) => ({
  sponsorship_criterion_id_a: a.id, sponsorship_criterion_id_b: b.id,
  sponsorship_criterion_name_a: a.name, sponsorship_criterion_name_b: b.name,
  value, criterion_a: a, criterion_b: b,
});
const applicantRow = (studentId: string, appId: string, first: string) => ({
  app_id: appId, student_id: uuidToBinary(studentId), interview_status: 'PENDING', exam_status: 'PENDING',
  student: { first_name: first, middle_name: '', last_name: 'Test' },
});
// Custom input values per (criterion, student).
const values: Record<string, Record<string, number>> = {
  [CRIT.gwa]: { [STUDENT_1]: 1.25, [STUDENT_2]: 2.75 },
  [CRIT.income]: { [STUDENT_1]: 8000, [STUDENT_2]: 30000 },
  [CRIT.essay]: { [STUDENT_1]: 70, [STUDENT_2]: 90 },
};
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const idByHex = (id: string) => hex(uuidToBinary(id));

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: 'financial assistance coordinator' } });
  __mockPrisma.sponsorship.findFirst.mockResolvedValue({ id: uuidToBinary(SPONSORSHIP_ID) });
  __mockPrisma.sponsorship.findMany.mockResolvedValue([]);
  __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([]);
  __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([]);
  __mockPrisma.customInputCriterion.findMany.mockImplementation(async ({ where }: any) => {
    const crit = Object.values(CRIT).find((c) => idByHex(c) === hex(where.sponsorship_criterion_id))!;
    return where.student_id.in.map((student_id: Uint8Array) => ({
      student_id, value: values[crit][[STUDENT_1, STUDENT_2].find((s) => idByHex(s) === hex(student_id))!],
    }));
  });
  __mockPrisma.rankingResult.updateMany.mockResolvedValue({ count: 0 });
  __mockPrisma.rankingResultEntry.findFirst.mockResolvedValue(null);
});

describe('computeRanking', () => {
  const gwa = criterionRow(CRIT.gwa, 'gwa', 'MIN');
  const income = criterionRow(CRIT.income, 'income', 'MIN');
  const essay = criterionRow(CRIT.essay, 'essay', 'MAX');

  it('refuses to rank without criteria', async () => {
    await expect(computeRanking(SPONSORSHIP_ID)).rejects.toThrow('set up the criteria');
  });

  it('refuses to rank with inconsistent saved comparisons', async () => {
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([
      pairwiseRow(gwa, income, 9), pairwiseRow(income, essay, 9), pairwiseRow(essay, gwa, 9),
    ]);
    await expect(computeRanking(SPONSORSHIP_ID)).rejects.toThrow(/Ranking is blocked: .*inconsistent \(CR = /);
  });

  it("keeps each criterion's own preference, even when it only appears on the B side", async () => {
    // income (MIN) only ever appears as criterion B; before the fix it inherited gwa/essay's metadata.
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([
      pairwiseRow(essay, gwa, 1), pairwiseRow(essay, income, 2), pairwiseRow(gwa, income, 2),
    ]);
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      applicantRow(STUDENT_1, 'APP-1', 'Ana'), applicantRow(STUDENT_2, 'APP-2', 'Ben'),
    ]);

    const ranking = await computeRanking(SPONSORSHIP_ID);

    expect(ranking.criteria.map((c) => [c.name, c.preference])).toEqual([['essay', 'MAX'], ['gwa', 'MIN'], ['income', 'MIN']]);
    expect(ranking.criteria.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(1, 12);
    expect(ranking.consistency.cr).toBeCloseTo(0, 10);
    // Ana: better GWA (1.25) and lower income outweigh Ben's better essay.
    expect(ranking.results.map((r) => [r.appId, r.rank])).toEqual([['APP-1', 1], ['APP-2', 2]]);
    expect(ranking.results[0].breakdown!.income.raw).toBe(8000);
  });

  it('leaves out a missing middle name instead of showing "null"', async () => {
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([pairwiseRow(essay, gwa, 1)]);
    const named = (row: ReturnType<typeof applicantRow>, middle_name: string | null) => ({ ...row, student: { ...row.student, middle_name } });
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      named(applicantRow(STUDENT_1, 'APP-1', 'Ana'), null), named(applicantRow(STUDENT_2, 'APP-2', 'Ben'), 'Cruz'),
    ]);

    const ranking = await computeRanking(SPONSORSHIP_ID);

    expect(ranking.results.map((r) => r.name).sort()).toEqual(['Ana Test', 'Ben Cruz Test']);
  });
});

describe('applicants with missing values', () => {
  const columnCriterion = (id: string, name: string, preference: 'MIN' | 'MAX', data_source = 'COLUMN', formula_type: string | null = null) =>
    ({ ...criterionRow(id, name, preference), data_source, formula_type });
  /** Ranks Ana and Ben on one column-based criterion plus an equal essay score. */
  const rankBy = async (criterion: any, columns: string[], students: Record<string, any>) => {
    const essay = criterionRow(CRIT.essay, 'essay', 'MAX');
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([pairwiseRow(criterion, essay, 1)]);
    __mockPrisma.criterionRequiredColumn.findMany.mockResolvedValue(columns.map((column) => ({ table: 'student', column })));
    __mockPrisma.customInputCriterion.findMany.mockImplementation(async ({ where }: any) =>
      where.student_id.in.map((student_id: Uint8Array) => ({ student_id, value: 80 })));
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      applicantRow(STUDENT_1, 'APP-1', 'Ana'), applicantRow(STUDENT_2, 'APP-2', 'Ben'),
    ]);
    __mockPrisma.student.findMany.mockImplementation(async ({ where }: any) =>
      where.id.in.map((id: Uint8Array) => ({ id, ...students[[STUDENT_1, STUDENT_2].find((s) => idByHex(s) === hex(id))!] })));
    return computeRanking(SPONSORSHIP_ID);
  };
  const INCOMES = ['father_income', 'mother_income', 'guardian_income'];

  it('leaves out a student without a college GWA instead of ranking them first', async () => {
    const ranking = await rankBy(columnCriterion(CRIT.gwa, 'gwa', 'MIN'), ['college_gwa'], {
      [STUDENT_1]: { college_gwa: null }, [STUDENT_2]: { college_gwa: 1.5 },
    });

    expect(ranking.results.map((r) => r.appId)).toEqual(['APP-2']);
    expect(ranking.excluded).toEqual([expect.objectContaining({
      studentId: STUDENT_1, appId: 'APP-1', reasons: [{ code: 'DATA_MISSING', message: 'No value for GWA.' }],
    })]);
  });

  it('keeps a real 0', async () => {
    const ranking = await rankBy(columnCriterion(CRIT.income, 'income', 'MIN'), ['father_income'], {
      [STUDENT_1]: { father_income: 0 }, [STUDENT_2]: { father_income: 9000 },
    });

    expect(ranking.excluded).toEqual([]);
    expect(ranking.results.map((r) => r.appId)).toEqual(['APP-1', 'APP-2']);
  });

  it('adds up the incomes that are filled in, and leaves out a student with none', async () => {
    const ranking = await rankBy(columnCriterion(CRIT.income, 'income', 'MIN', 'COMPUTED', 'SUM'), INCOMES, {
      [STUDENT_1]: { father_income: 5000, mother_income: null, guardian_income: null },
      [STUDENT_2]: { father_income: null, mother_income: null, guardian_income: null },
    });

    expect(ranking.results.map((r) => [r.appId, r.breakdown!.income.raw])).toEqual([['APP-1', 5000]]);
    expect(ranking.excluded.map((e) => e.appId)).toEqual(['APP-2']);
  });

  it('reads an unanswered yes/no field as No', async () => {
    const ranking = await rankBy(columnCriterion(CRIT.gwa, 'pwd', 'MAX'), ['is_pwd'], {
      [STUDENT_1]: { is_pwd: null }, [STUDENT_2]: { is_pwd: true },
    });

    expect(ranking.excluded).toEqual([]);
    expect(ranking.results.map((r) => r.appId)).toEqual(['APP-2', 'APP-1']);
  });

  it('leaves out a student with no score entered for a custom criterion', async () => {
    const gwa = criterionRow(CRIT.gwa, 'gwa', 'MIN');
    const essay = criterionRow(CRIT.essay, 'essay', 'MAX');
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([pairwiseRow(gwa, essay, 1)]);
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([applicantRow(STUDENT_1, 'APP-1', 'Ana')]);
    __mockPrisma.customInputCriterion.findMany.mockResolvedValue([]);

    const ranking = await computeRanking(SPONSORSHIP_ID);

    expect(ranking.results).toEqual([]);
    expect(ranking.excluded[0].reasons.map((r) => r.message)).toEqual(['No value for GWA.', 'No value for ESSAY.']);
    await expect(finalizeRanking(SPONSORSHIP_ID, `Bearer ${token}`)).rejects.toThrow('missing a value');
    expect(__mockPrisma.rankingResult.create).not.toHaveBeenCalled();
  });
});

describe('finalize and the RANKED gate', () => {
  const gwa = criterionRow(CRIT.gwa, 'gwa', 'MIN');
  const essay = criterionRow(CRIT.essay, 'essay', 'MAX');

  beforeEach(() => {
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([pairwiseRow(gwa, essay, 3)]);
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      applicantRow(STUDENT_1, 'APP-1', 'Ana'), applicantRow(STUDENT_2, 'APP-2', 'Ben'),
    ]);
    __mockPrisma.rankingResult.create.mockImplementation(async ({ data }: any) => ({
      id: uuidToBinary(USER_ID), sponsorship_id: data.sponsorship_id, criteria: data.criteria,
      consistency_ratio: data.consistency_ratio, lambda_max: data.lambda_max,
      finalized_at: new Date('2026-12-13T00:00:00Z'), finalized_by: data.finalized_by,
      entries: data.entries.create, exclusions: data.exclusions.create,
    }));
  });

  it('saves every row, retires the previous snapshot and records who finalized', async () => {
    const snapshot = await finalizeRanking(SPONSORSHIP_ID, `Bearer ${token}`);

    expect(__mockPrisma.rankingResult.updateMany).toHaveBeenCalledWith({
      where: { sponsorship_id: uuidToBinary(SPONSORSHIP_ID), is_active: true }, data: { is_active: false },
    });
    const data = __mockPrisma.rankingResult.create.mock.calls[0][0].data;
    expect(data.finalized_by).toEqual(uuidToBinary(USER_ID));
    expect(data.entries.create).toHaveLength(2);
    expect(snapshot.results.map((r) => r.appId)).toEqual(['APP-1', 'APP-2']);
    expect(snapshot.criteria.map((c) => c.name)).toEqual(['gwa', 'essay']);
    expect(snapshot.excluded).toEqual([]);
  });

  it('refuses to finalize with nobody to rank', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([]);
    await expect(finalizeRanking(SPONSORSHIP_ID, `Bearer ${token}`)).rejects.toThrow('no applicants');
    expect(__mockPrisma.rankingResult.create).not.toHaveBeenCalled();
  });

  it('POST /rank-student/:id/finalize returns the saved snapshot', async () => {
    const res = await authed(request(app).post(`/api/v1/sponsorships/rank-student/${SPONSORSHIP_ID}/finalize`));

    expect(res.status).toBeLessThan(300);
    expect(res.body.data.results).toHaveLength(2);
  });

  it('refuses to mark an applicant RANKED before a finalized ranking includes them', async () => {
    __mockPrisma.student.findUnique.mockResolvedValue({ id: uuidToBinary(STUDENT_1) });
    __mockPrisma.sponsorshipApplication.findFirst.mockResolvedValue({ id: uuidToBinary(STUDENT_1) });

    const res = await authed(request(app).put(`/api/v1/sponsorships/coordinator/students/${STUDENT_1}/status`))
      .send({ sponsorshipId: SPONSORSHIP_ID, appStage: 'RANKING_SELECTION', appStatus: 'RANKED' });

    expect(res.status).toBe(400);
    expect(res.text).toContain('Finalize the ranking');
    expect(__mockPrisma.sponsorshipApplication.update).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/reports/ranking/:id', () => {
  it('exports the finalized ranking as a PDF', async () => {
    __mockPrisma.rankingResult.findFirst.mockResolvedValue({
      id: uuidToBinary(USER_ID), sponsorship_id: uuidToBinary(SPONSORSHIP_ID),
      criteria: [{ id: CRIT.gwa, name: 'gwa', label: 'College GWA', preference: 'MIN', weight: 0.75 },
                 { id: CRIT.essay, name: 'essay', label: 'Essay', preference: 'MAX', weight: 0.25 }],
      consistency_ratio: 0, lambda_max: 2, finalized_at: new Date(), finalized_by: uuidToBinary(USER_ID),
      entries: [{
        rank: 1, student_id: uuidToBinary(STUDENT_1), app_id: 'APP-1', student_name: 'Ana Test',
        score: 1, s_plus: 0, s_minus: 0.3, breakdown: { gwa: { raw: 1.25, normalized: 0.4, weighted: 0.3 }, essay: { raw: 70, normalized: 0.6, weighted: 0.15 } },
      }],
    });
    __mockPrisma.sponsorship.findMany.mockResolvedValue([{ id: uuidToBinary(SPONSORSHIP_ID), name: 'CEPALCO', batch_number: 2 }]);

    const res = await authed(request(app).get(`/api/v1/reports/ranking/${SPONSORSHIP_ID}?format=pdf`));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/ranking-results-.*\.pdf/);
  });

  it('says so when nothing has been finalized', async () => {
    __mockPrisma.rankingResult.findFirst.mockResolvedValue(null);

    const res = await authed(request(app).get(`/api/v1/reports/ranking/${SPONSORSHIP_ID}?format=xlsx`));

    expect(res.status).toBe(400);
    expect(res.text).toContain('no finalized ranking');
  });
});
