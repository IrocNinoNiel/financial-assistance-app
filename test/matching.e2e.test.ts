/**
 * End-to-end test of eligibility rules, matching runs and award locking against the real database
 * in DATABASE_URL. It proves what the mocked tests cannot: the queries, constraints and row locks.
 *
 * Needs the migrations and `npm run prisma-seed`. Removes everything it creates.
 * RUN:  npx jest test/matching.e2e.test.ts --forceExit
 */
jest.unmock('@prisma/client');

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';

const app = require('../app').default;
import { binaryToUuid } from '../utils';

const prisma = new PrismaClient();
const STAMP = Date.now();
type Id = Uint8Array<ArrayBuffer>;

const created = { users: [] as Id[], students: [] as Id[], sponsorships: [] as Id[], years: [] as Id[], categories: [] as Id[] };
const students: Record<string, { id: Id; uuid: string; token: string }> = {};
const grants: Record<string, { id: Id; uuid: string }> = {};
let adminId: Id;
let adminToken: string;
let cityId: number;
let runId: string;

const sign = (email: string, id: Id) => jwt.sign({ email, userId: binaryToUuid(id) }, process.env.SECRET_KEY as string, { expiresIn: '1h' });
const call = (method: 'get' | 'post' | 'put', path: string, body?: any, token = adminToken) => {
  const req = (request(app) as any)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`);
  return body ? req.send(body) : req;
};
const pair = (grant: string, student: string, extra = {}) => ({ sponsorshipId: grants[grant].uuid, studentId: students[student].uuid, ...extra });

const createStudent = async (name: string, income: number) => {
  const role = await prisma.role.findUnique({ where: { name: 'Student' } });
  const email = `e2e.match.${name}.${STAMP}@example.com`;
  const user = await prisma.user.create({
    data: { role_id: role!.id, first_name: name, last_name: 'Match', username: `e2e_match_${name}_${STAMP}`, mobile_number: '09000000000', email, password: 'x' },
  });
  created.users.push(user.id);
  const student = await prisma.student.create({ data: { user_id: user.id, first_name: name, last_name: 'Match', father_income: income, permanent_citymun_id: cityId } as any });
  created.students.push(student.id);
  students[name] = { id: student.id, uuid: binaryToUuid(student.id), token: sign(email, user.id) };
};

/** A sponsorship with two custom criteria and applicants already in the ranking stage. */
const createGrant = async (key: string, limit: number, scores: Record<string, number>) => {
  const now = new Date();
  const sponsorship = await prisma.sponsorship.create({
    data: {
      name: `E2E Matching ${key} ${STAMP}`, sponsor_id: adminId, coordinator_id: adminId, academic_year_id: created.years[0],
      duration_from: now, duration_to: new Date(now.getTime() + 86400000), batch_number: (STAMP % 100000) + created.sponsorships.length,
      limit, slot: 50, fund_allocation: 100000, allowance_per_student: 1000, status: 'CLOSED', created_by: adminId, updated_by: adminId,
    },
  });
  created.sponsorships.push(sponsorship.id);
  grants[key] = { id: sponsorship.id, uuid: binaryToUuid(sponsorship.id) };

  const criteria = [];
  for (const name of ['essay', 'interview']) {
    criteria.push(await prisma.sponsorshipCriterion.create({
      data: { sponsorship_id: sponsorship.id, criterion_category_id: created.categories[0], name, label: name, data_source: 'CUSTOM_INPUT', preference: 'MAX' },
    }));
  }
  await prisma.sponsorshipCriteriaPairwise.create({
    data: {
      sponsorship_id: sponsorship.id, value: 1, sponsorship_criterion_id_a: criteria[0].id, sponsorship_criterion_name_a: 'essay',
      sponsorship_criterion_id_b: criteria[1].id, sponsorship_criterion_name_b: 'interview',
    },
  });
  for (const [name, value] of Object.entries(scores)) {
    await prisma.sponsorshipApplication.create({
      data: {
        app_id: `E2E-${key}-${name}-${STAMP}`, student_id: students[name].id, sponsorship_id: sponsorship.id, created_by: adminId, updated_by: adminId,
        application_stage: 'RANKING_SELECTION', application_status: 'PENDING_RANKING_SELECTION',
      },
    });
    await prisma.customInputCriterion.createMany({
      data: criteria.map((c) => ({ sponsorship_criterion_id: c.id, sponsorship_id: sponsorship.id, student_id: students[name].id, value })),
    });
  }
};

beforeAll(async () => {
  const admin = await prisma.user.findFirst({ where: { email: 'admin@gmail.com' } });
  const city = await prisma.citymun.findFirst();
  if (!admin || !city) throw new Error('Seed data missing: run npm run prisma-seed and npm run prisma-sql.');
  adminId = admin.id;
  adminToken = sign(admin.email, admin.id);
  cityId = city.id;
  const year = await prisma.academicYear.create({
    data: { academic_year_start: 2090, academic_year_end: 2091, school_term: 1, date_from: new Date(), date_to: new Date(), created_by: adminId, updated_by: adminId },
  });
  created.years.push(year.id);
  created.categories.push((await prisma.criterionCategory.create({ data: { name: `E2E ${STAMP}` } })).id);

  for (const name of ['Ana', 'Ben', 'Carl', 'Dina']) await createStudent(name, 100);
  await createStudent('Eve', 999999);
  // The worked example in docs/MULTI_MATCHING_PLAN.md. Eve has the best scores but fails the income rule.
  await createGrant('A', 2, { Eve: 99, Ana: 95, Ben: 90, Carl: 85, Dina: 80 });
  await createGrant('B', 1, { Carl: 95, Ana: 90, Dina: 85 });
  await createGrant('C', 1, { Eve: 90, Ben: 80 });
  await prisma.sponsorship.update({ where: { id: grants.A.id }, data: { max_family_income: 5000, citymuns: { create: { citymun_id: cityId } } } });
}, 60000);

afterAll(async () => {
  const sponsorship_id = { in: created.sponsorships };
  const runs = await prisma.matchingRunGrant.findMany({ where: { sponsorship_id } });
  await prisma.matchingRun.deleteMany({ where: { id: { in: runs.map((r) => r.run_id) } } });
  await prisma.rankingResult.deleteMany({ where: { sponsorship_id } });
  await prisma.customInputCriterion.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorshipCriteriaPairwise.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorshipCriterion.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorshipApplication.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorshipCitymun.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorship.deleteMany({ where: { id: sponsorship_id } });
  await prisma.student.deleteMany({ where: { id: { in: created.students } } });
  await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  await prisma.criterionCategory.deleteMany({ where: { id: { in: created.categories } } });
  await prisma.academicYear.deleteMany({ where: { id: { in: created.years } } });
  await prisma.$disconnect();
}, 60000);

const statusOf = async (grant: string, student: string) =>
  prisma.sponsorshipApplication.findFirst({ where: { sponsorship_id: grants[grant].id, student_id: students[student].id } });

describe('E2E: matching runs (real DB)', () => {
  it('finalizes rankings, leaving out who fails the rules', async () => {
    for (const key of ['A', 'B', 'C']) {
      const route = `/sponsorships/rank-student/${grants[key].uuid}/finalize`;
      const res = await call('post', route);
      expect(res.status).toBe(201);
      if (key === 'A') {
        expect(res.body.data.results.map((r: any) => r.studentId)).toEqual(['Ana', 'Ben', 'Carl', 'Dina'].map((n) => students[n].uuid));
        expect(res.body.data.excluded).toMatchObject([{ studentId: students.Eve.uuid, reasons: [{ code: 'INCOME_TOO_HIGH', actual: 999999, required: 5000 }] }]);
      }
    }
  });

  it('creates a draft with the expected outcomes', async () => {
    const candidates = (await call('get', '/matching-runs/candidates')).body.data;
    expect(candidates.find((c: any) => c.sponsorshipId === grants.A.uuid)).toMatchObject({ selectable: true, seats: 2 });

    const res = await call('post', '/matching-runs', { name: `E2E run ${STAMP}`, sponsorshipIds: [grants.A.uuid, grants.B.uuid] });
    expect(res.status).toBe(201);
    runId = res.body.data.id;
    expect(res.body.data.counts).toMatchObject({ total: 5, AWARDED: 3, WAITLISTED: 1, CONFLICT_SKIPPED: 2, INELIGIBLE: 1 });
  });

  it('blocks single awards and re-finalizing meanwhile', async () => {
    const award = await call('put', `/sponsorships/coordinator/students/${students.Dina.uuid}/status`, { sponsorshipId: grants.A.uuid, appStage: 'RANKING_SELECTION', appStatus: 'RANKED' });
    expect(award.status).toBe(400);
    expect(award.text).toContain('E2E run');
    expect((await call('post', `/sponsorships/rank-student/${grants.A.uuid}/finalize`)).status).toBe(400);
  });

  it('adds and removes an override', async () => {
    const added = await call('post', `/matching-runs/${runId}/overrides`, pair('A', 'Ana', { reason: 'Test' }));
    expect(added.status).toBe(201);
    expect(added.body.data.counts.WAITLISTED).toBe(1);
    const removed = await request(app).delete(`/api/v1/matching-runs/${runId}/overrides/${added.body.data.overrides[0].id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(removed.body.data.overrides).toEqual([]);
  });

  it('confirms once when two people press Confirm together', async () => {
    const both = await Promise.all([call('post', `/matching-runs/${runId}/confirm`), call('post', `/matching-runs/${runId}/confirm`)]);
    expect(both.map((r: any) => r.status).sort()).toEqual([200, 400]);
    expect(await statusOf('A', 'Ana')).toMatchObject({ application_stage: 'FINAS_PROPER', application_status: 'AWARDED' });
    const numbers = [(await statusOf('A', 'Ana'))!.award_number, (await statusOf('A', 'Ben'))!.award_number];
    expect(numbers.map((n) => n!.slice(-4))).toEqual(['0001', '0002']);
    expect(await prisma.notification.count({ where: { user_id: { in: created.users } } })).toBe(5);
  });

  it('records a decline and awards the suggested replacement once', async () => {
    const declined = await call('post', `/matching-runs/${runId}/decline`, pair('A', 'Ben', { reason: 'Moved' }));
    expect(declined.body.data.suggestedReplacement.studentId).toBe(students.Dina.uuid);
    expect((await statusOf('A', 'Ben'))!.application_status).toBe('DECLINED');

    const both = await Promise.all([1, 2].map(() => call('post', `/matching-runs/${runId}/replacements`, pair('A', 'Dina'))));
    expect(both.map((r: any) => r.status).sort()).toEqual([200, 400]);
    expect((await statusOf('A', 'Dina'))!.award_number!.slice(-4)).toBe('0003');
  });

  it('lists, filters and exports results', async () => {
    const list = await call('get', `/matching-runs/${runId}/results?outcome=DECLINED`);
    expect(list.body.data).toMatchObject({ total: 1, data: [{ studentId: students.Ben.uuid }] });
    expect((await call('get', `/matching-runs/${runId}/export`)).text.trim().split('\r\n')).toHaveLength(6);
    expect((await call('get', '/matching-runs')).body.data.data.some((r: any) => r.id === runId)).toBe(true);
  });

  it('shows a student only their own results', async () => {
    const res = await call('get', '/matching-runs/me', undefined, students.Eve.token);
    expect(res.status).toBe(200);
    expect(res.body.data.runs[0].results).toMatchObject([{ outcome: 'INELIGIBLE', nearMiss: true }]);
    expect((await call('get', `/matching-runs/${runId}`, undefined, students.Eve.token)).status).toBe(400);
  });

  it('gives the last seat to only one of two simultaneous single awards', async () => {
    const award = (name: string) =>
      call('put', `/sponsorships/coordinator/students/${students[name].uuid}/status`, { sponsorshipId: grants.C.uuid, appStage: 'RANKING_SELECTION', appStatus: 'RANKED' });
    const both = await Promise.all([award('Eve'), award('Ben')]);
    expect(both.map((r: any) => r.status).sort()).toEqual([200, 400]);
    expect(await prisma.sponsorshipApplication.count({ where: { sponsorship_id: grants.C.id, application_status: 'AWARDED' } })).toBe(1);
  });

  it('closes the run', async () => {
    expect((await call('post', `/matching-runs/${runId}/close`)).body.data.status).toBe('CLOSED');
  });
});
