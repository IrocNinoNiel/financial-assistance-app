process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import jwt from 'jsonwebtoken';
import request from 'supertest';
import * as sponsorshipRepository from '../sponsorship/repository';
import { binaryToUuid, uuidToBinary } from '../utils';

const { __mockPrisma: db } = require('@prisma/client');
const app = require('../app').default;

// --- A small in-memory database: just the queries the matching module makes. ---

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const bin = (n: number) => uuidToBinary(uid(n));
const str = (v: any) => (v instanceof Uint8Array ? binaryToUuid(v) : v instanceof Date ? v.getTime() : v);
const matches = (row: any, where: any = {}): boolean =>
  Object.entries(where).every(([k, c]: [string, any]) => {
    if (c === undefined) return true;
    if (c && typeof c === 'object' && !(c instanceof Uint8Array)) {
      if ('in' in c) return c.in.map(str).includes(str(row[k]));
      if ('startsWith' in c) return String(row[k] ?? '').startsWith(c.startsWith);
      if ('not' in c) return str(row[k]) !== str(c.not);
      if ('gt' in c) return row[k] > c.gt;
      if ('every' in c) return row[k].every((r: any) => matches(r, c.every));
      return matches(row[k], c);
    }
    return str(row[k]) === str(c);
  });
const apply = (row: any, data: any) => {
  for (const [k, v] of Object.entries<any>(data)) row[k] = v && typeof v === 'object' && 'decrement' in v ? row[k] - v.decrement : v;
  return row;
};

const ADMIN = 900, COORD = 901, OTHER = 902, YEAR = 800, A = 1, B = 2;
const [ANA, BEN, CARL, DINA, EVE] = [11, 12, 13, 14, 15];
let t: Record<string, any[]>;
let nextId: number;
let ranking: number;

const addRanking = (sponsorship: number, students: number[], exclusions: any[] = []) => {
  t.rankings.push({
    id: bin(ranking++), sponsorship: uid(sponsorship), finalized_at: new Date(), is_active: true,
    entries: students.map((s, i) => ({ student_id: bin(s), app_id: `APP-${sponsorship}-${s}`, student_name: `Student ${s}`, rank: i + 1, score: 0.9 - i / 10 })),
    exclusions,
  });
};
const addApplication = (sponsorship: number, student: number) => t.applications.push({
  id: bin(nextId++), app_id: `APP-${sponsorship}-${student}`, student_id: bin(student), sponsorship_id: bin(sponsorship),
  application_stage: 'RANKING_SELECTION', application_status: 'PENDING_RANKING_SELECTION', application_date: new Date('2026-08-01'), award_number: null, record_status: true,
});
const applicationOf = (sponsorship: number, student: number) =>
  t.applications.find((a) => str(a.sponsorship_id) === uid(sponsorship) && str(a.student_id) === uid(student));

beforeEach(() => {
  jest.clearAllMocks();
  nextId = 1000; ranking = 500;
  const sponsorship = (n: number, name: string, limit: number) => ({
    id: bin(n), name, batch_number: n, limit, fund_allocation: 100000, allowance_per_student: 1000, academic_year_id: bin(YEAR),
    allow_existing_scholarship: true, record_status: true, coordinator_id: bin(COORD), academicYear: null, schools: [], citymuns: [], requirements: [],
  });
  const student = (n: number, income: number) => ({
    id: bin(n), user_id: bin(n + 100), father_income: income, mother_income: null, guardian_income: null, record_status: true,
    shs_gwa: 90, college_gwa: null, college_program_name: 'BSIT', has_external_scholarship: false, permanent_citymun_id: null, files: [],
  });
  t = {
    sponsorships: [sponsorship(A, 'Grant A', 2), sponsorship(B, 'Grant B', 1)],
    students: [student(ANA, 100), student(BEN, 100), student(CARL, 100), student(DINA, 100), student(EVE, 999999)],
    applications: [], rankings: [], runs: [], results: [], overrides: [], notifications: [],
  };
  // The worked example in docs/MULTI_MATCHING_PLAN.md, plus Eve, who failed the income rule of Grant A.
  addRanking(A, [ANA, BEN, CARL, DINA], [{ student_id: bin(EVE), app_id: 'APP-1-15', student_name: 'Student 15', reasons: [{ code: 'INCOME_TOO_HIGH', message: 'Family income is 999999; the maximum is 5000.' }] }]);
  addRanking(B, [CARL, ANA, DINA]);
  [ANA, BEN, CARL, DINA, EVE].forEach((s) => addApplication(A, s));
  [CARL, ANA, DINA].forEach((s) => addApplication(B, s));

  db.$transaction.mockImplementation(async (work: any) => {
    const before = Object.fromEntries(Object.entries(t).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
    try { return await work(db); } catch (err) { t = before; throw err; }
  });
  db.$queryRaw.mockResolvedValue([]);
  db.user.findUnique.mockImplementation(async ({ where }: any) => {
    const id = Object.values(where).map(str)[0];
    return { role: { name: id === uid(ADMIN) ? 'system admin' : [uid(COORD), uid(OTHER)].includes(id as string) ? 'financial assistance coordinator' : 'student' } };
  });

  const activeGrants = (sponsorshipId: any) =>
    t.runs.filter((r) => ['DRAFT', 'CONFIRMED'].includes(r.status) && r.grants.some((g: any) => str(g.sponsorship_id) === str(sponsorshipId))).map((run) => ({ run }));
  db.sponsorship.findMany.mockImplementation(async ({ where }: any) => t.sponsorships.filter((s) => matches(s, where)).map((s) => ({
    ...s, matchingRuns: activeGrants(s.id), rankingResults: t.rankings.filter((r) => r.is_active && r.sponsorship === str(s.id)),
  })));
  db.sponsorship.findUnique.mockImplementation(async ({ where }: any) => t.sponsorships.find((s) => matches(s, where)));
  db.matchingRunGrant.findFirst.mockImplementation(async ({ where }: any) => activeGrants(where.sponsorship_id)[0] ?? null);
  db.matchingRunGrant.update.mockImplementation(async ({ where, data }: any) => {
    const key = where.run_id_sponsorship_id;
    const run = t.runs.find((r) => str(r.id) === str(key.run_id));
    run.grants = run.grants.map((g: any) => (str(g.sponsorship_id) === str(key.sponsorship_id) ? { ...g, ...data } : g));
  });
  db.sponsorshipApplication.findMany.mockImplementation(async ({ where }: any) => t.applications.filter((a) => matches(a, where)).map((a) => ({ ...a })));
  db.sponsorshipApplication.groupBy.mockImplementation(async ({ where }: any) => {
    const counts = new Map<string, any>();
    for (const a of t.applications.filter((x) => matches(x, where))) {
      const c = counts.get(str(a.sponsorship_id)) ?? { sponsorship_id: a.sponsorship_id, _count: { _all: 0 } };
      c._count._all++; counts.set(str(a.sponsorship_id), c);
    }
    return [...counts.values()];
  });
  const updateMany = (rows: () => any[]) => async ({ where, data }: any) => {
    const hit = rows().filter((r) => matches(r, where));
    hit.forEach((r) => apply(r, data));
    return { count: hit.length };
  };
  const deleteMany = (name: string) => async ({ where }: any) => {
    const before = t[name].length;
    t[name] = t[name].filter((r) => !matches(r, where));
    return { count: before - t[name].length };
  };
  db.sponsorshipApplication.updateMany.mockImplementation(updateMany(() => t.applications));
  db.student.findMany.mockImplementation(async ({ where }: any) => t.students.filter((s) => matches(s, where)));
  db.student.findFirst.mockImplementation(async ({ where }: any) => t.students.find((s) => matches(s, where)) ?? null);

  const loadRun = (r: any) => {
    const grants = r.grants.map((g: any) => ({ ...g, sponsorship: t.sponsorships.find((s) => str(s.id) === str(g.sponsorship_id)) }));
    return { ...r, grants, overrides: t.overrides.filter((o) => str(o.run_id) === str(r.id)) };
  };
  db.matchingRun.create.mockImplementation(async ({ data }: any) => {
    const run = { id: bin(nextId++), status: 'DRAFT', method: 'PRIORITY_GREEDY', created_at: new Date(), ...data, grants: data.grants.create };
    t.runs.push(run);
    return run;
  });
  db.matchingRun.findFirst.mockImplementation(async ({ where }: any) => t.runs.map(loadRun).find((r) => matches(r, where)) ?? null);
  db.matchingRun.findMany.mockImplementation(async ({ where }: any) => t.runs.map(loadRun).filter((r) => matches(r, where)));
  db.matchingRun.count.mockImplementation(async ({ where }: any) => t.runs.map(loadRun).filter((r) => matches(r, where)).length);
  db.matchingRun.updateMany.mockImplementation(updateMany(() => t.runs));
  db.matchingResult.createMany.mockImplementation(async ({ data }: any) => { data.forEach((d: any) => t.results.push({ id: bin(nextId++), is_replacement: false, ...d })); });
  db.matchingResult.deleteMany.mockImplementation(deleteMany('results'));
  db.matchingResult.findMany.mockImplementation(async ({ where }: any) => t.results
    .map((r) => ({ ...r, run: t.runs.find((x) => str(x.id) === str(r.run_id)), sponsorship: t.sponsorships.find((s) => str(s.id) === str(r.sponsorship_id)) }))
    .filter((r) => matches(r, where)));
  db.matchingResult.update.mockImplementation(async ({ where, data }: any) => apply(t.results.find((r) => matches(r, where)), data));
  db.matchingResult.updateMany.mockImplementation(updateMany(() => t.results));
  db.matchingOverride.create.mockImplementation(async ({ data }: any) => { t.overrides.push({ id: bin(nextId++), created_at: new Date(), ...data }); });
  db.matchingOverride.deleteMany.mockImplementation(deleteMany('overrides'));
  db.notification.createMany.mockImplementation(async ({ data }: any) => { t.notifications.push(...data); });
});

const as = (user: number) => `Bearer ${jwt.sign({ email: 'x@example.com', userId: uid(user) }, process.env.SECRET_KEY as string, { expiresIn: '1h' })}`;
const api = (method: 'get' | 'post' | 'delete', path: string, body?: any, user = COORD) => {
  const req = (request(app) as any)[method](`/api/v1/matching-runs${path}`).set('Authorization', as(user));
  return body ? req.send(body) : req;
};
const create = async () => {
  const res = await api('post', '/', { name: 'Run 1', sponsorshipIds: [uid(A), uid(B)] });
  expect(res.status).toBe(201);
  return res.body.data;
};
const outcomes = () => Object.fromEntries(t.results.map((r) => [
  `${str(r.sponsorship_id) === uid(A) ? 'A' : 'B'}:${Number(str(r.student_id).slice(-4))}`, r.waitlist_position ? `${r.outcome}#${r.waitlist_position}` : r.outcome,
]));
const EXPECTED = {
  'A:11': 'AWARDED', 'A:12': 'AWARDED', 'A:13': 'CONFLICT_SKIPPED', 'A:14': 'WAITLISTED#1', 'A:15': 'INELIGIBLE',
  'B:13': 'AWARDED', 'B:11': 'CONFLICT_SKIPPED', 'B:14': 'WAITLISTED#1',
};
const errorOf = (res: any) => JSON.stringify(res.body);

describe('draft runs', () => {
  it('calculates the worked example without awarding anyone', async () => {
    const run = await create();
    expect(outcomes()).toEqual(EXPECTED);
    expect(run).toMatchObject({ status: 'DRAFT', counts: { total: 5, AWARDED: 3, WAITLISTED: 1, CONFLICT_SKIPPED: 2, INELIGIBLE: 1 } });
    expect(run.grants[0]).toMatchObject({ seats: 2, awarded: 2, unfilled: 0, waitlisted: 1, leftoverBudget: 98000, cutoff: { rank: 2 } });
    expect(t.applications.some((a) => a.application_status === 'AWARDED')).toBe(false);
    expect(t.notifications).toHaveLength(0);
    // The lock has to be the transaction's first query.
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(db.sponsorship.findMany.mock.invocationCallOrder[0]);
  });

  it('refuses bad selections', async () => {
    const attempt = (ids: string[], user = COORD) => api('post', '/', { name: 'R', sponsorshipIds: ids }, user);
    expect((await attempt([uid(A)])).status).toBe(400);
    expect((await attempt([uid(A), uid(A)])).status).toBe(400);
    expect(errorOf(await attempt([uid(A), uid(B)], OTHER))).toContain('not handled by you');

    t.sponsorships[1].academic_year_id = bin(801);
    expect(errorOf(await attempt([uid(A), uid(B)]))).toContain('same academic year');
    t.sponsorships[1].academic_year_id = bin(YEAR);

    t.sponsorships[1].allowance_per_student = null;
    expect(errorOf(await attempt([uid(A), uid(B)]))).toContain('allowance per student');
    const candidates = (await api('get', '/candidates')).body.data;
    expect(candidates.map((c: any) => c.selectable)).toEqual([true, false]);
    t.sponsorships[1].allowance_per_student = 1000;

    await create();
    expect(errorOf(await attempt([uid(A), uid(B)]))).toContain('Run 1');
  });

  it('limits seats by the fund, not only by the limit', async () => {
    t.sponsorships[0].fund_allocation = 1999;
    const run = await create();
    expect(run.grants[0]).toMatchObject({ seats: 1, leftoverBudget: 999 });
    expect(run.alerts.map((a: any) => a.code)).toContain('LEFTOVER_BUDGET');
  });

  it('marks an outside scholarship as ineligible only where the sponsorship forbids it', async () => {
    t.students[0].has_external_scholarship = true;
    t.sponsorships[0].allow_existing_scholarship = false;
    await create();
    expect(outcomes()).toMatchObject({ 'A:11': 'INELIGIBLE', 'A:12': 'AWARDED', 'B:13': 'AWARDED', 'B:11': 'WAITLISTED#1' });
  });

  it('recalculates after an override is added and removed', async () => {
    const run = await create();
    expect((await api('post', `/${run.id}/overrides`, { sponsorshipId: uid(A), studentId: uid(ANA), reason: '  ' })).status).toBe(400);

    const added = await api('post', `/${run.id}/overrides`, { sponsorshipId: uid(A), studentId: uid(ANA), reason: 'Committee decision' });
    expect(added.status).toBe(201);
    expect(outcomes()).toMatchObject({ 'A:11': 'EXCLUDED', 'A:12': 'AWARDED', 'A:14': 'AWARDED', 'B:13': 'AWARDED', 'B:11': 'WAITLISTED#1' });
    expect(added.body.data.overrides[0]).toMatchObject({ reason: 'Committee decision', createdBy: uid(COORD) });

    expect((await api('delete', `/${run.id}/overrides/${added.body.data.overrides[0].id}`)).status).toBe(200);
    expect(outcomes()).toEqual(EXPECTED);
  });

  it('releases its sponsorships when discarded', async () => {
    const run = await create();
    expect((await api('post', `/${run.id}/discard`)).status).toBe(200);
    expect((await api('post', `/${run.id}/confirm`)).status).toBe(400);
    await create();
  });
});

describe('confirming', () => {
  it('awards the matched students with award numbers and notifies everyone once', async () => {
    const run = await create();
    const res = await api('post', `/${run.id}/confirm`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CONFIRMED');
    expect(applicationOf(A, ANA)).toMatchObject({ application_stage: 'FINAS_PROPER', application_status: 'AWARDED', award_number: 'AWD-001-0001' });
    expect(applicationOf(A, BEN).award_number).toBe('AWD-001-0002');
    expect(applicationOf(B, CARL).award_number).toBe('AWD-002-0001');
    expect(applicationOf(A, CARL).application_status).toBe('PENDING_RANKING_SELECTION');
    expect(t.notifications.map((n) => str(n.user_id)).sort()).toEqual([111, 112, 113, 114, 115].map(uid));

    expect((await api('post', `/${run.id}/confirm`)).status).toBe(400);
  });

  it.each([
    ['the seats', () => { t.sponsorships[0].limit = 1; }],
    ['the fund', () => { t.sponsorships[0].fund_allocation = 1000; }],
    ['an application', () => { applicationOf(A, ANA).application_status = 'REJECTED'; }],
    ['an award', () => { applicationOf(A, DINA).application_status = 'AWARDED'; }],
  ])('refuses and awards nobody when %s changed after the draft', async (_what, change) => {
    const run = await create();
    change();
    const res = await api('post', `/${run.id}/confirm`);
    expect(res.status).toBe(400);
    expect(errorOf(res)).toContain('Recalculate');
    expect(applicationOf(A, BEN).application_status).toBe('PENDING_RANKING_SELECTION');

    expect((await api('post', `/${run.id}/recalculate`)).status).toBe(200);
    expect((await api('post', `/${run.id}/confirm`)).status).toBe(200);
  });

  it('keeps the awards when notifying fails', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    db.notification.createMany.mockRejectedValue(new Error('down'));
    const run = await create();
    expect((await api('post', `/${run.id}/confirm`)).status).toBe(200);
    expect(applicationOf(A, ANA).application_status).toBe('AWARDED');
    quiet.mockRestore();
  });
});

describe('declines and replacements', () => {
  const confirmed = async () => {
    const run = await create();
    await api('post', `/${run.id}/confirm`);
    return run.id;
  };

  it('suggests Dina when Ben declines, and awards her only on approval', async () => {
    const id = await confirmed();
    expect((await api('get', `/${id}/replacements`)).body.data).toEqual([]);

    const res = await api('post', `/${id}/decline`, { sponsorshipId: uid(A), studentId: uid(BEN), reason: 'Moved away' });
    expect(res.status).toBe(200);
    expect(res.body.data.suggestedReplacement).toMatchObject({ studentId: uid(DINA), waitlistPosition: 1 });
    expect(applicationOf(A, BEN)).toMatchObject({ application_status: 'DECLINED', status_remarks: 'Moved away', award_number: 'AWD-001-0002' });
    expect(applicationOf(A, DINA).application_status).toBe('PENDING_RANKING_SELECTION');

    expect((await api('post', `/${id}/replacements`, { sponsorshipId: uid(A), studentId: uid(CARL) })).status).toBe(400);
    expect((await api('post', `/${id}/replacements`, { sponsorshipId: uid(A), studentId: uid(DINA) })).status).toBe(200);
    expect(applicationOf(A, DINA)).toMatchObject({ application_status: 'AWARDED', award_number: 'AWD-001-0003' });
    expect(outcomes()).toMatchObject({ 'A:12': 'DECLINED', 'A:14': 'AWARDED', 'B:14': 'CONFLICT_SKIPPED', 'A:11': 'AWARDED', 'B:13': 'AWARDED' });
    expect((await api('post', `/${id}/replacements`, { sponsorshipId: uid(A), studentId: uid(DINA) })).status).toBe(400);
  });

  it('moves the rest of the waitlist up', async () => {
    t.sponsorships[0].limit = 1; // A: Ana; Ben #1, Dina #2
    const id = await confirmed();
    expect(outcomes()).toMatchObject({ 'A:12': 'WAITLISTED#1', 'A:14': 'WAITLISTED#2' });
    await api('post', `/${id}/decline`, { sponsorshipId: uid(A), studentId: uid(ANA), reason: 'No' });
    await api('post', `/${id}/replacements`, { sponsorshipId: uid(A), studentId: uid(BEN) });
    expect(outcomes()).toMatchObject({ 'A:12': 'AWARDED', 'A:14': 'WAITLISTED#1' });
  });

  it('needs a reason, an award in this run and a confirmed run', async () => {
    const run = await create();
    const decline = (studentId: number, reason?: string) => api('post', `/${run.id}/decline`, { sponsorshipId: uid(A), studentId: uid(studentId), reason });
    expect((await decline(BEN, 'x')).status).toBe(400);
    await api('post', `/${run.id}/confirm`);
    expect((await decline(BEN)).status).toBe(400);
    expect((await decline(DINA, 'x')).status).toBe(400);
  });

  it('stops replacements once the run is closed', async () => {
    const id = await confirmed();
    await api('post', `/${id}/decline`, { sponsorshipId: uid(A), studentId: uid(BEN), reason: 'x' });
    expect((await api('post', `/${id}/close`)).body.data.status).toBe('CLOSED');
    expect((await api('post', `/${id}/replacements`, { sponsorshipId: uid(A), studentId: uid(DINA) })).status).toBe(400);
  });
});

describe('reading results', () => {
  it('filters, searches and pages', async () => {
    const { id } = await create();
    const list = async (q: string) => (await api('get', `/${id}/results${q}`)).body.data;
    expect((await list('')).data.map((r: any) => r.outcome)).toEqual(['AWARDED', 'AWARDED', 'AWARDED', 'WAITLISTED', 'INELIGIBLE']);
    expect((await list('?outcome=CONFLICT_SKIPPED')).data.map((r: any) => r.studentId).sort()).toEqual([uid(ANA), uid(CARL)]);
    const second = await list('?offset=1&limit=2');
    expect(second.data).toHaveLength(2);
    expect(second.total).toBe(5);
    const [eve] = (await list('?search=student 15')).data;
    expect(eve).toMatchObject({ nearMiss: true, familyIncome: 999999, program: 'BSIT' });
    expect(eve.recommendation).toContain('Near miss for');
    expect((await api('get', `/${id}/results?outcome=NOPE`)).status).toBe(400);
  });

  it('exports a CSV that a spreadsheet cannot run as a formula', async () => {
    t.rankings[0].entries[0].student_name = '=HYPERLINK("x"), Ana';
    const { id } = await create();
    const res = await api('get', `/${id}/export`);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain(`"'=HYPERLINK(""x""), Ana"`);
    expect(res.text.trim().split('\r\n')).toHaveLength(6);
  });

  it('shows a student only their own confirmed results, without staff details', async () => {
    const { id } = await create();
    await api('post', `/${id}/overrides`, { sponsorshipId: uid(A), studentId: uid(BEN), reason: 'Secret staff note' });
    db.sponsorship.findMany.mockClear();
    expect((await api('get', '/me', undefined, BEN + 100)).body.data.runs).toEqual([]); // still a draft
    await api('post', `/${id}/confirm`);

    const res = await api('get', '/me', undefined, BEN + 100);
    expect(res.status).toBe(200);
    expect(res.body.data.runs[0].results).toHaveLength(1);
    expect(res.body.data.runs[0].results[0].outcome).toBe('EXCLUDED');
    for (const hidden of ['Secret', 'Student 1', 'score', 'rank']) expect(res.text).not.toContain(hidden);

    for (const path of [`/${id}`, `/${id}/results`, `/${id}/export`, '/']) expect((await api('get', path, undefined, BEN + 100)).status).toBe(400);
  });

  it('suggests open scholarships only to a student without an award, and only those they qualify for', async () => {
    const { id } = await create();
    await api('post', `/${id}/confirm`);
    const open = { slot: 10, coordinator_id: bin(OTHER) };
    t.sponsorships.push(
      { ...t.sponsorships[0], ...open, id: bin(3), name: 'Open to all' },
      { ...t.sponsorships[0], ...open, id: bin(4), name: 'Low income', max_family_income: 50 },
    );
    jest.spyOn(sponsorshipRepository, 'findOpenSponsorshipIdsRepo').mockResolvedValue([bin(A), bin(3), bin(4)]);
    db.student.findUnique.mockImplementation(async ({ where }: any) => t.students.find((s) => matches(s, where)));

    const mine = async (student: number) => (await api('get', '/me', undefined, student + 100)).body.data.suggestedSponsorships;
    expect((await mine(DINA)).map((s: any) => s.sponsorshipId)).toEqual([uid(3)]);
    expect(await mine(ANA)).toEqual([]);
  });

  it("hides a run from a coordinator who does not handle all its sponsorships, but not from an admin", async () => {
    const { id } = await create();
    expect((await api('get', `/${id}`, undefined, OTHER)).status).toBe(400);
    expect((await api('get', `/${id}`, undefined, ADMIN)).status).toBe(200);
    t.sponsorships[1].coordinator_id = bin(OTHER);
    expect((await api('get', `/${id}`)).status).toBe(400);
  });
});
