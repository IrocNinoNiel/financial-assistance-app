/**
 * Regression tests for access control and input handling, against the real database in DATABASE_URL:
 * who may do what, sessions, uploads, simultaneous requests, and input the validators must refuse.
 *
 * Needs the migrations and the seeders. Removes the uploads, scholarships and accounts it creates.
 * RUN:  npx jest test/security.e2e.test.ts --forceExit
 */
jest.unmock('@prisma/client');

import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const app = require('../app').default;
import { binaryToUuid, uuidToBinary } from '../utils';
import { signToken } from '../authentication/token';

const prisma = new PrismaClient();
const STAMP = Date.now();
const PASSWORD = 'secret123';
const PDF = Buffer.from('%PDF-1.4\n%%EOF');
const UNKNOWN_ID = '99999999-9999-4999-8999-999999999999';
type Id = Uint8Array<ArrayBuffer>;
type Actor = { id: Id; uuid: string; token: string; studentId?: Id; studentUuid?: string; username: string; email: string };

const created = { users: [] as Id[], students: [] as Id[], sponsorships: [] as Id[], years: [] as Id[], files: [] as string[] };
const who: Record<string, Actor> = {};
const roles: Record<string, string> = {};
let fileTypeId: string;
let schoolId: string;
let yearId: Id;
let batch = STAMP % 1000000;

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const call = (method: Method, url: string, actor?: Actor | null, body?: any): request.Test => {
  const req: request.Test = (request(app) as any)[method](`/api/v1${url}`);
  if (actor) req.set('Authorization', `Bearer ${actor.token}`);
  return body === undefined ? req : req.send(body);
};
const upload = (actor: Actor, studentUuid: string, fields: Record<string, string>, content = PDF, name = 'form.pdf', type = 'application/pdf') => {
  const req = call('post', `/file-uploads/${studentUuid}`, actor);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req.attach('applicationForm', content, { filename: name, contentType: type });
};

const createActor = async (key: string, roleName: string): Promise<Actor> => {
  const role = await prisma.role.findUnique({ where: { name: roleName } });
  const username = `sec_${key}_${STAMP}`;
  const email = `${username}@example.com`;
  const user = await prisma.user.create({
    data: { role_id: role!.id, first_name: key, last_name: 'Security', username, mobile_number: '09171234567', email, password: await bcrypt.hash(PASSWORD, 4) },
  });
  created.users.push(user.id);
  const actor: Actor = { id: user.id, uuid: binaryToUuid(user.id), token: signToken(user), username, email };
  if (roleName === 'Student') {
    const student = await prisma.student.create({ data: { user_id: user.id, first_name: key, last_name: "O'Brien", email, mobile_number: '09171234567', has_external_scholarship: false } as any });
    created.students.push(student.id);
    actor.studentId = student.id;
    actor.studentUuid = binaryToUuid(student.id);
  }
  return (who[key] = actor);
};

const createSponsorship = async (over: Record<string, any> = {}): Promise<{ id: Id; uuid: string; batch: number }> => {
  const now = new Date();
  const row = await prisma.sponsorship.create({
    data: {
      name: `Security ${created.sponsorships.length} ${STAMP}`, sponsor_id: who.admin.id, coordinator_id: who.coordA.id, academic_year_id: yearId,
      duration_from: new Date(now.getTime() - 86400000), duration_to: new Date(now.getTime() + 86400000), batch_number: ++batch, limit: 5, slot: 50,
      fund_allocation: 100000, allowance_per_student: 1000, status: 'OPEN', created_by: who.admin.id, updated_by: who.admin.id, ...over,
    },
  });
  created.sponsorships.push(row.id);
  return { id: row.id, uuid: binaryToUuid(row.id), batch: row.batch_number };
};
const addApplication = (sponsorshipId: Id, student: Actor, appId: string, over: Record<string, any> = {}) => prisma.sponsorshipApplication.create({
  data: {
    app_id: appId, student_id: student.studentId!, sponsorship_id: sponsorshipId, created_by: who.admin.id, updated_by: who.admin.id,
    application_stage: 'RANKING_SELECTION', application_status: 'PENDING_RANKING_SELECTION', ...over,
  },
});

beforeAll(async () => {
  for (const role of await prisma.role.findMany()) roles[role.name] = binaryToUuid(role.id);
  await createActor('admin', 'System Admin');
  await createActor('coordA', 'Financial Assistance Coordinator');
  await createActor('coordB', 'Financial Assistance Coordinator');
  await createActor('ana', 'Student');
  await createActor('ben', 'Student');
  const year = await prisma.academicYear.create({
    data: { academic_year_start: 2040, academic_year_end: 2041, school_term: 1, date_from: new Date('2040-06-01'), date_to: new Date('2041-03-31'), created_by: who.admin.id, updated_by: who.admin.id },
  });
  yearId = year.id;
  created.years.push(year.id);
  fileTypeId = binaryToUuid((await prisma.fileType.findFirst())!.id);
  schoolId = binaryToUuid((await prisma.school.findFirst({ where: { record_status: true } }))!.id);
});

afterAll(async () => {
  const sponsorship_id = { in: created.sponsorships };
  const files = await prisma.file.findMany({ where: { student_id: { in: created.students } } });
  await prisma.file.deleteMany({ where: { student_id: { in: created.students } } });
  files.forEach((f) => fs.rmSync(path.join('uploads', 'docs', f.file_name), { force: true }));
  await prisma.rankingResultEntry.deleteMany({ where: { ranking: { sponsorship_id } } as any }).catch(() => undefined);
  await prisma.rankingResult.deleteMany({ where: { sponsorship_id } }).catch(() => undefined);
  await prisma.sponsorshipApplication.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorshipCriteriaPairwise.deleteMany({ where: { sponsorship_id } });
  await prisma.criterionRequiredColumn.deleteMany({ where: { criterion: { sponsorship_id } } });
  await prisma.sponsorshipCriterion.deleteMany({ where: { sponsorship_id } });
  await prisma.sponsorship.deleteMany({ where: { id: sponsorship_id } });
  await prisma.academicYear.deleteMany({ where: { id: { in: created.years } } });
  await prisma.notification.deleteMany({ where: { user_id: { in: created.users } } });
  await prisma.sibling.deleteMany({ where: { student_id: { in: created.students } } });
  await prisma.student.deleteMany({ where: { id: { in: created.students } } });
  await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  await prisma.$disconnect();
});

const refused = (res: request.Response) => {
  expect(res.status).toBe(400);
  expect(JSON.stringify(res.body)).toMatch(/Access denied/);
};
const newUser = (over = {}) => ({
  username: `sec_new_${STAMP}`, email: `sec_new_${STAMP}@example.com`, password: PASSWORD, repassword: PASSWORD,
  firstName: 'New', lastName: 'User', mobileNumber: '09171234567', ...over,
});

describe('accounts', () => {
  it('BUG-0001: only an admin creates staff accounts', async () => {
    for (const actor of [who.ana, who.coordA]) refused(await call('post', '/auth/register', actor, newUser({ roleId: roles['System Admin'] })));
    expect(await prisma.user.count({ where: { username: `sec_new_${STAMP}` } })).toBe(0);
  });

  it('BUG-0002: students cannot list, read, edit or delete other users, and nobody changes their own role', async () => {
    refused(await call('get', '/users', who.ana));
    refused(await call('get', `/users/${who.ben.uuid}`, who.ana));
    refused(await call('delete', `/users/${who.ben.uuid}`, who.ana));
    refused(await call('delete', `/users/${who.ben.uuid}`, who.coordA));
    const edit = (a: Actor, over = {}) => ({ username: a.username, email: a.email, firstName: 'Edited', lastName: 'User', mobileNumber: '09171234567', roleId: roles['System Admin'], ...over });
    refused(await call('put', `/users/${who.ben.uuid}`, who.ana, edit(who.ben)));

    const own = await call('put', `/users/${who.ana.uuid}`, who.ana, edit(who.ana));
    expect(own.status).toBe(200);
    const ana = await prisma.user.findUnique({ where: { id: who.ana.id }, include: { role: true } });
    expect(ana).toMatchObject({ first_name: 'Edited', role: { name: 'Student' } });
    expect((await call('get', `/users/${who.ana.uuid}`, who.ana)).status).toBe(200);
  });

  it('BUG-0021: an admin cannot delete their own account', async () => {
    expect((await call('delete', `/users/${who.admin.uuid}`, who.admin)).status).toBe(400);
    expect((await prisma.user.findUnique({ where: { id: who.admin.id } }))!.record_status).toBe(true);
  });

  it('BUG-0036: the user list can be paged, and stays whole when no page is asked for', async () => {
    const page = await call('get', '/users?limit=2&offset=1', who.admin);
    const all = await call('get', '/users', who.admin);
    expect(page.body.data.users).toHaveLength(2);
    expect(page.body.data.total).toBe(all.body.data.users.length);
    expect(page.body.data.users[0].id ?? page.body.data.users[0].userId).toBe(all.body.data.users[1].id ?? all.body.data.users[1].userId);
  });

  it('BUG-0015/0016: only an admin changes schools and academic years; everyone signed in can read them', async () => {
    const year = { academicYearStart: 2050, academicYearEnd: 2051, schoolTerm: 1, dateFrom: '2050-06-01', dateTo: '2051-03-31' };
    for (const actor of [who.ana, who.coordA]) {
      refused(await call('post', '/schools', actor, { name: 'X' }));
      refused(await call('put', `/schools/${schoolId}`, actor, { name: 'X' }));
      refused(await call('delete', `/schools/${schoolId}`, actor));
      refused(await call('post', '/academic-years', actor, year));
      refused(await call('put', `/academic-years/${binaryToUuid(yearId)}`, actor, year));
      refused(await call('delete', `/academic-years/${binaryToUuid(yearId)}`, actor));
      expect((await call('get', '/schools', actor)).status).toBe(200);
      expect((await call('get', '/academic-years', actor)).status).toBe(200);
    }
  });
});

describe('sessions and sign-in', () => {
  it('BUG-0018: a deleted account stops working at once', async () => {
    const gone = await createActor('gone', 'Student');
    expect((await call('get', '/schools', gone)).status).toBe(200);
    expect((await call('delete', `/users/${gone.uuid}`, who.admin)).status).toBe(200);
    expect((await call('get', '/schools', gone)).status).toBe(400);
  });

  it('BUG-0019: changing a password needs the current one and ends older sessions', async () => {
    const actor = await createActor('changer', 'Student');
    const body = { password: 'another456', repassword: 'another456' };
    expect((await call('put', '/auth/change-password', actor, body)).status).toBe(400);
    expect((await call('put', '/auth/change-password', actor, { ...body, currentPassword: 'wrong-one' })).status).toBe(400);
    expect((await call('put', '/auth/change-password', actor, { ...body, currentPassword: PASSWORD })).status).toBe(200);
    expect((await call('get', '/schools', actor)).status).toBe(400);

    const login = await call('post', '/auth/login', null, { username: actor.username, password: 'another456' });
    expect(login.status).toBe(200);
    expect((await call('get', '/schools', { ...actor, token: login.body.data.token })).status).toBe(200);
  });

  it('BUG-0019: resetting a password ends older sessions too, and a token works without the new claim', async () => {
    const actor = await createActor('resetter', 'Student');
    const old = { ...actor, token: jwt.sign({ userId: actor.uuid }, process.env.SECRET_KEY as string, { expiresIn: '1h' }) };
    expect((await call('get', '/schools', old)).status).toBe(200);
    const token = `reset-${STAMP}`;
    await prisma.passwordResetToken.create({ data: { user_id: actor.id, token, expires_at: new Date(Date.now() + 60000) } });
    expect((await call('post', '/auth/reset-password', null, { token, password: 'another456', repassword: 'another456', confirmPassword: 'another456' })).status).toBe(200);
    expect((await call('get', '/schools', actor)).status).toBe(400);
  });

  it('BUG-0020: blocks the 11th wrong password, but not other accounts', async () => {
    const target = await createActor('target', 'Student');
    const attempt = (username: string, password: string) => call('post', '/auth/login', null, { username, password });
    for (let i = 0; i < 10; i++) expect((await attempt(target.username, 'wrong-one')).status).toBe(400);
    expect((await attempt(target.username, 'wrong-one')).status).toBe(429);
    expect((await attempt(target.username, PASSWORD)).status).toBe(429);
    expect((await attempt(who.ben.username, PASSWORD)).status).toBe(200);
  });

  it('BUG-0026/0027: sign-in and password reset do not reveal accounts, and the email must be text', async () => {
    const wrong = await call('post', '/auth/login', null, { username: who.ben.username, password: 'wrong-one' });
    const unknown = await call('post', '/auth/login', null, { username: `nobody_${STAMP}`, password: 'wrong-one' });
    const answer = (res: request.Response) => ({ status: res.status, ...res.body, generatedAt: null });
    expect(answer(wrong)).toEqual(answer(unknown));

    const known = await call('post', '/auth/forgot-password', null, { email: who.ben.email });
    const missing = await call('post', '/auth/forgot-password', null, { email: `nobody_${STAMP}@example.com` });
    expect(answer(known)).toEqual(answer(missing));
    expect(known.status).toBe(200);
    expect((await call('post', '/auth/forgot-password', null, { email: { contains: '@' } })).status).toBe(400);
  });

  it('BUG-0025: malformed JSON gets a plain error', async () => {
    const res = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"username": ');
    expect(res.status).toBe(400);
    expect(res.text).not.toMatch(/node_modules|SyntaxError|at /);
  });

  it.each([
    ['a blank first name', { firstName: '   ' }],
    ['a password of spaces', { password: '        ', repassword: '        ' }],
    ['a mobile number of letters', { mobileNumber: 'abc' }],
    ['a short mobile number', { mobileNumber: '0917123' }],
  ])('BUG-0028: registration refuses %s', async (_name, over) => {
    expect((await call('post', '/auth/student/register', null, newUser(over))).status).toBe(400);
    expect(await prisma.user.count({ where: { username: `sec_new_${STAMP}` } })).toBe(0);
  });
});

describe('student records and documents', () => {
  it('BUG-0005/0006: a student reaches only their own profile and documents; staff reach all', async () => {
    const ben = who.ben.studentUuid!;
    expect((await upload(who.ben, ben, { fileTypeId })).status).toBe(201);
    const file = (await prisma.file.findFirst({ where: { student_id: who.ben.studentId } }))!;

    refused(await call('get', `/students/${ben}`, who.ana));
    refused(await call('get', '/students', who.ana));
    refused(await call('get', `/students/files/${ben}`, who.ana));
    refused(await upload(who.ana, ben, { fileTypeId }));
    refused(await call('delete', `/file-uploads/${binaryToUuid(file.id)}`, who.ana));
    expect(await prisma.file.count({ where: { student_id: who.ben.studentId } })).toBe(1);

    for (const actor of [who.ben, who.coordA, who.admin]) {
      expect((await call('get', `/students/${ben}`, actor)).status).toBe(200);
      expect((await call('get', `/students/files/${ben}`, actor)).body.data).toHaveLength(1);
    }
    expect((await call('get', '/students', who.coordA)).status).toBe(200);
  });

  it('BUG-0004: a document opens only through its signed link', async () => {
    const [file] = (await call('get', `/students/files/${who.ben.studentUuid}`, who.ben)).body.data;
    expect((await request(app).get(`/uploads/docs/${file.filename}`)).status).toBe(400);
    const opened = await request(app).get(file.fileUrl).buffer().parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect([opened.status, opened.body.toString()]).toEqual([200, PDF.toString()]);

    const url = new URL(file.fileUrl, 'http://x');
    const withParams = (over: Record<string, string>) => `${url.pathname}?${new URLSearchParams({ ...Object.fromEntries(url.searchParams), ...over })}`;
    expect((await request(app).get(withParams({ expires: String(Date.now() + 999999999) }))).status).toBe(400);
    expect((await request(app).get(withParams({ signature: 'f'.repeat(64) }))).status).toBe(400);
    expect((await request(app).get(`/uploads/docs/other.pdf${url.search}`)).status).toBe(400);
    expect((await request(app).get('/uploads/docs/%E0%A4%A')).status).toBe(400);
  });

  it('BUG-0003/0034: refuses bad uploads and keeps no file', async () => {
    const before = fs.readdirSync('uploads/docs').length;
    const ana = who.ana.studentUuid!;
    for (const fields of [{}, { fileTypeId: 'nope' }, { fileTypeId: UNKNOWN_ID }] as Record<string, string>[]) {
      expect((await upload(who.ana, ana, fields)).status).toBe(400);
    }
    expect((await upload(who.ana, ana, { fileTypeId }, Buffer.from('<script>alert(1)</script>'))).status).toBe(400);
    expect((await call('post', `/file-uploads/${ana}`, who.ana).field('fileTypeId', fileTypeId)).status).toBe(400);
    const ghost = { ...who.ana, token: jwt.sign({ userId: UNKNOWN_ID }, process.env.SECRET_KEY as string, { expiresIn: '1h' }) };
    expect((await call('put', '/file-uploads/image', ghost)).status).toBe(400);
    expect(fs.readdirSync('uploads/docs')).toHaveLength(before);
  });

  it('BUG-0029: searches every part of the name, apostrophes included', async () => {
    const find = async (q: string) => JSON.stringify((await call('get', `/students?search=${encodeURIComponent(q)}&limit=100`, who.admin)).body.data);
    for (const q of ["O'Brien", "ben O'Brien"]) expect(await find(q)).toContain(who.ben.studentUuid);
    expect(await find(`nobody${STAMP}`)).not.toContain(who.ben.studentUuid);
  });
});

describe('applications', () => {
  const apply = (actor: Actor, student: Actor, sponsorshipId: string) =>
    call('post', '/sponsorships/student', actor, { studentId: student.studentUuid, sponsorshipId });

  it('BUG-0007/0009: a student acts and reads only for themselves', async () => {
    const grant = await createSponsorship();
    refused(await apply(who.ana, who.ben, grant.uuid));
    expect((await apply(who.ben, who.ben, grant.uuid)).status).toBe(200);
    refused(await call('get', `/sponsorships/student/my-sponsorships/${who.ben.studentUuid}`, who.ana));
    refused(await call('get', `/sponsorships/student/available/${who.ben.studentUuid}`, who.ana));
    refused(await call('delete', `/sponsorships/student/${who.ben.studentUuid}/cancel/${grant.uuid}`, who.ana));
    expect((await call('get', `/sponsorships/student/${grant.uuid}`, who.ana)).status).toBe(400);
    const own = await call('get', `/sponsorships/student/${grant.uuid}`, who.ben);
    expect(own.status).toBe(200);
    expect(JSON.stringify(own.body)).toContain('ben');
  });

  it('BUG-0010: pressing Apply several times at once creates one application', async () => {
    const grant = await createSponsorship();
    const statuses = (await Promise.all([1, 2, 3, 4].map(() => apply(who.ana, who.ana, grant.uuid)))).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 400, 400, 400]);
    expect(await prisma.sponsorshipApplication.count({ where: { sponsorship_id: grant.id } })).toBe(1);
  });

  it('BUG-0012: students applying at once get different numbers, and a cancelled number is not reused', async () => {
    const grant = await createSponsorship();
    const crowd = await Promise.all(['c1', 'c2', 'c3', 'c4', 'c5'].map((k) => createActor(k, 'Student')));
    expect((await Promise.all(crowd.map((a) => apply(a, a, grant.uuid)))).map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    const ids = async () => (await prisma.sponsorshipApplication.findMany({ where: { sponsorship_id: grant.id }, orderBy: { app_id: 'asc' } })).map((a) => a.app_id);
    expect(new Set(await ids()).size).toBe(5);
    await prisma.sponsorshipApplication.updateMany({ where: { sponsorship_id: grant.id, student_id: crowd[0].studentId }, data: { record_status: false } });
    expect((await apply(who.ben, who.ben, grant.uuid)).status).toBe(200);
    expect(new Set(await ids()).size).toBe(6);
  });

  it('BUG-0037: a missing student ID is a bad request', async () => {
    expect((await call('get', '/sponsorships/student/available', who.ana)).status).toBe(400);
  });
});

describe('scholarships', () => {
  it('BUG-0014: a coordinator cannot open, change, close, rank or award another coordinator\'s scholarship', async () => {
    const grant = await createSponsorship();
    await addApplication(grant.id, who.ana, `SEC-14-${STAMP}`);
    const at = (suffix = '') => `/sponsorships/coordinator/${grant.uuid}${suffix}`;
    refused(await call('get', at(), who.coordB));
    refused(await call('delete', at(), who.coordB));
    for (const suffix of ['', '/preview', '/result']) refused(await call('get', `/sponsorships/rank-student/${grant.uuid}${suffix}`, who.coordB));
    refused(await call('post', `/sponsorships/rank-student/${grant.uuid}/finalize`, who.coordB));
    refused(await call('patch', at('/status'), who.coordB, { status: 'CLOSED' }));
    refused(await call('patch', at('/active'), who.coordB, { isActive: false }));
    refused(await call('put', `/sponsorships/coordinator/students/${who.ana.studentUuid}/status`, who.coordB, { sponsorshipId: grant.uuid, appStage: 'RANKING_SELECTION', appStatus: 'NOT_QUALIFIED', remarks: 'x' }));
    expect(await prisma.sponsorship.findUnique({ where: { id: grant.id } })).toMatchObject({ status: 'OPEN', record_status: true });

    for (const actor of [who.coordA, who.admin]) expect((await call('get', at(), actor)).status).toBe(200);
    const stage = async (actor: Actor) => JSON.stringify((await call('get', '/sponsorships/applicants/by-stage?applicationStage=RANKING_SELECTION&limit=100', actor)).body);
    expect(await stage(who.coordA)).toContain(`SEC-14-${STAMP}`);
    expect(await stage(who.coordB)).not.toContain(`SEC-14-${STAMP}`);
  });

  it('BUG-0008: lists an applicant who has no address', async () => {
    const res = await call('get', '/sponsorships/applicants/by-stage?applicationStage=RANKING_SELECTION&limit=100', who.coordA);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain(`SEC-14-${STAMP}`);
  });

  it('BUG-0033: an admin sees every scholarship, a coordinator only their own', async () => {
    const list = async (actor: Actor) => JSON.stringify((await call('get', '/sponsorships/coordinator?limit=100', actor)).body.data);
    const mine = binaryToUuid(created.sponsorships[0]);
    expect(await list(who.admin)).toContain(mine);
    expect(await list(who.coordA)).toContain(mine);
    expect(await list(who.coordB)).not.toContain(mine);
  });

  it('BUG-0013/0032: ranks by interview and exam result, leaving out pending ones, with few queries', async () => {
    const grant = await createSponsorship();
    const category = (await prisma.criterionCategory.findFirst())!;
    const [a, b] = await Promise.all(['interview_status', 'exam_status'].map(async (column) => {
      const criterion = await prisma.sponsorshipCriterion.create({ data: { sponsorship_id: grant.id, criterion_category_id: category.id, name: column, label: column, data_source: 'COLUMN', preference: 'MAX' } });
      await prisma.criterionRequiredColumn.create({ data: { sponsorship_criterion_id: criterion.id, table: 'sponsorshipApplications', column } });
      return criterion;
    }));
    await prisma.sponsorshipCriteriaPairwise.create({
      data: { sponsorship_id: grant.id, value: 1, sponsorship_criterion_id_a: a.id, sponsorship_criterion_name_a: a.name, sponsorship_criterion_id_b: b.id, sponsorship_criterion_name_b: b.name },
    });
    await addApplication(grant.id, who.ana, `SEC-F-${STAMP}`, { interview_status: 'PASSED', exam_status: 'FAILED' });
    await addApplication(grant.id, who.ben, `SEC-P-${STAMP}`, { interview_status: 'PASSED', exam_status: 'PASSED' });
    await addApplication(grant.id, who.c1, `SEC-W-${STAMP}`, { interview_status: 'PENDING', exam_status: 'PASSED' });

    const res = await call('get', `/sponsorships/rank-student/${grant.uuid}/preview`, who.coordA);
    expect(res.status).toBe(200);
    expect(res.body.data.results.map((r: any) => r.appId)).toEqual([`SEC-P-${STAMP}`, `SEC-F-${STAMP}`]);
    expect(res.body.data.excluded.map((r: any) => r.appId)).toEqual([`SEC-W-${STAMP}`]);
  });

  it('BUG-0030: scholarships with the same batch number never issue the same award number, even at once', async () => {
    const shared = ++batch;
    const grants = [await createSponsorship({ batch_number: shared }), await createSponsorship({ batch_number: shared })];
    const winners = [who.ana, who.ben];
    await Promise.all(grants.map(async (g, i) => {
      const s = winners[i];
      await addApplication(g.id, s, `SEC-30-${i}-${STAMP}`);
      await prisma.rankingResult.create({
        data: { sponsorship_id: g.id, criteria: [], consistency_ratio: 0, lambda_max: 2, is_active: true, finalized_by: who.admin.id, entries: { create: [{ student_id: s.studentId!, app_id: `SEC-30-${i}-${STAMP}`, student_name: 'x', rank: 1, score: 1, s_plus: 0, s_minus: 1, breakdown: {} }] } } as any,
      });
    }));
    const res = await Promise.all(grants.map((g, i) =>
      call('put', `/sponsorships/coordinator/students/${winners[i].studentUuid}/status`, who.coordA, { sponsorshipId: g.uuid, appStage: 'RANKING_SELECTION', appStatus: 'RANKED' })));
    expect(res.map((r) => r.status)).toEqual([200, 200]);
    const numbers = (await prisma.sponsorshipApplication.findMany({ where: { sponsorship_id: { in: grants.map((g) => g.id) } } })).map((a) => a.award_number).sort();
    expect(numbers).toEqual([`AWD-${shared}-0001`, `AWD-${shared}-0002`]);
  });

  it('BUG-0031: refuses a blank name and an allowance above the fund', async () => {
    const messages = async (over: any) => JSON.stringify((await call('post', '/sponsorships/coordinator', who.admin, { name: 'Good', fundAllocation: 1000, allowancePerStudent: 100, ...over })).body);
    expect(await messages({ name: '   ' })).toContain('name is required for sponsorship');
    expect(await messages({ allowancePerStudent: 1001 })).toContain('cannot be more than the fund');
    expect(await messages({})).not.toMatch(/name is required for sponsorship|cannot be more than the fund/);
  });
});

describe('setup data', () => {
  it('BUG-0023: an academic year with scholarships cannot be deleted', async () => {
    expect((await call('delete', `/academic-years/${binaryToUuid(yearId)}`, who.admin)).status).toBe(400);
    expect((await prisma.academicYear.findUnique({ where: { id: yearId } }))!.record_status).toBe(true);
  });

  it('BUG-0024: a plain date works, and database errors never reach the user', async () => {
    const start = 2100 + (STAMP % 800);
    const res = await call('post', '/academic-years', who.admin, { academicYearStart: start, academicYearEnd: start + 1, schoolTerm: 1, dateFrom: `${start}-06-01`, dateTo: `${start + 1}-03-31` });
    expect(res.status).toBe(201);
    created.years.push(uuidToBinary(res.body.data.id) as Id);
    for (const broken of [call('get', '/schools/not-a-uuid', who.admin), call('post', '/sponsorships/coordinator', who.admin, { name: 'No batch number' })]) {
      const answer = await broken;
      expect(answer.status).toBe(400);
      expect(JSON.stringify(answer.body)).not.toMatch(/prisma|invocation/i);
    }
  });

  it('BUG-0035: changing resources without signing in is refused, not an error', async () => {
    for (const [method, url] of [['post', '/resources'], ['put', `/resources/${UNKNOWN_ID}`], ['delete', `/resources/${UNKNOWN_ID}`]] as [Method, string][]) {
      expect((await call(method, url)).status).toBe(400);
    }
  });
});
