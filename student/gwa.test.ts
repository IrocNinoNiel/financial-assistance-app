import { validationResult } from 'express-validator';
import { validateUpdateCriterionPayload, validateUpdateStudent } from '../middleware/validation';
import { convertStudentResponseToStudent, toStudentResponse } from '../utils/converter';
import { getDataSources } from '../sponsorship/service';

const { __mockPrisma } = require('@prisma/client');

const STUDENT_ID = '11111111-2222-4333-8444-555555555555';
const USER_ID = '66666666-2222-4333-8444-555555555555';

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.student.findUnique.mockResolvedValue({ id: Buffer.alloc(16, 1) });
});

const run = async (chains: any[], req: any) => {
  for (const chain of chains) if (typeof chain.run === 'function') await chain.run(req);
  return validationResult(req).array();
};

describe('student GWA validation', () => {
  const gwaErrors = async (body: Record<string, unknown>) =>
    (await run(validateUpdateStudent as any[], { body, params: { studentId: STUDENT_ID }, query: {}, headers: {}, cookies: {} }))
      .filter((e: any) => /gwa/i.test(e.path))
      .map((e: any) => e.msg);

  it('accepts a Senior High GWA from 75 to 100, decimals included', async () => {
    expect(await gwaErrors({ shsGwa: 92.5 })).toEqual([]);
    expect(await gwaErrors({ shsGwa: 75 })).toEqual([]);
    expect(await gwaErrors({ shsGwa: 100 })).toEqual([]);
  });

  it('rejects a Senior High GWA on the college scale', async () => {
    expect(await gwaErrors({ shsGwa: 1.5 })).toEqual(['Senior High GWA must be a number from 75 to 100']);
  });

  it('accepts a College GWA from 1.0 to 5.0 and rejects anything else', async () => {
    expect(await gwaErrors({ collegeGwa: 1.75 })).toEqual([]);
    expect(await gwaErrors({ collegeGwa: 90 })).toEqual(['College GWA must be a number from 1.0 to 5.0']);
  });

  it('still accepts the legacy gwa field on the college scale', async () => {
    expect(await gwaErrors({ gwa: 2.25 })).toEqual([]);
    expect(await gwaErrors({ gwa: 88 })).toEqual(['College GWA must be a number from 1.0 to 5.0']);
  });

  it('allows clearing a GWA with null', async () => {
    expect(await gwaErrors({ shsGwa: null, collegeGwa: null })).toEqual([]);
  });
});

describe('student GWA storage', () => {
  const toModel = (body: Record<string, unknown>) => convertStudentResponseToStudent({ userId: USER_ID, ...body } as any, USER_ID);

  it('stores both scales in their own columns', () => {
    const model = toModel({ shsGwa: 92.5, collegeGwa: 1.75 });
    expect(model.shs_gwa).toBe(92.5);
    expect(model.college_gwa).toBe(1.75);
  });

  it('maps the legacy gwa field to college_gwa', () => {
    expect(toModel({ gwa: 2 }).college_gwa).toBe(2);
  });

  it('leaves stored GWA values alone when the update does not send them', () => {
    const model = toModel({});
    expect(model.shs_gwa).toBeUndefined();
    expect(model.college_gwa).toBeUndefined();
  });

  it('returns both values, with gwa kept as the college value', () => {
    const res = toStudentResponse({ id: Buffer.alloc(16, 1), user_id: Buffer.alloc(16, 2), shs_gwa: 90, college_gwa: 1.5 });
    expect(res).toEqual(expect.objectContaining({ shsGwa: 90, collegeGwa: 1.5, gwa: 1.5 }));
  });
});

describe('GWA ranking criteria', () => {
  const criterion = (requiredColumns: { table: string; column: string }[], preference: string) => ({
    label: 'GWA', name: 'gwa', dataSource: requiredColumns.length > 1 ? 'COMPUTED' : 'COLUMN',
    formulaType: 'AVG', preference, requiredColumns,
  });
  const criteriaErrors = async (criteria: any[]) => {
    const req: any = { body: { criteria, pairwise: [] }, params: {}, query: {}, headers: {}, cookies: {} };
    const errors = await run(validateUpdateCriterionPayload as any[], req);
    return { req, messages: errors.filter((e: any) => e.path === 'criteria').map((e: any) => e.msg) };
  };

  it('forces Senior High GWA to "higher is better" even if MIN was picked', async () => {
    const { req, messages } = await criteriaErrors([criterion([{ table: 'student', column: 'shs_gwa' }], 'MIN')]);
    expect(messages).toEqual([]);
    expect(req.body.criteria[0].preference).toBe('MAX');
  });

  it('forces College GWA to "lower is better" even if MAX was picked', async () => {
    const { req } = await criteriaErrors([criterion([{ table: 'student', column: 'college_gwa' }], 'MAX')]);
    expect(req.body.criteria[0].preference).toBe('MIN');
  });

  it('refuses a GWA column combined with another column', async () => {
    const { messages } = await criteriaErrors([criterion([
      { table: 'student', column: 'shs_gwa' }, { table: 'student', column: 'college_gwa' },
    ], 'MAX')]);
    expect(messages[0]).toContain('A GWA criterion must use only one GWA column');
  });

  it('no longer accepts the old gwa column', async () => {
    const { messages } = await criteriaErrors([criterion([{ table: 'student', column: 'gwa' }], 'MIN')]);
    expect(messages.length).toBeGreaterThan(0);
  });

  it('leaves the preference of other columns as picked', async () => {
    const { req } = await criteriaErrors([criterion([{ table: 'student', column: 'father_income' }], 'MIN')]);
    expect(req.body.criteria[0].preference).toBe('MIN');
  });

  it('tells the criteria form which columns have a fixed direction', async () => {
    const student = (await getDataSources()).find((t) => t.name === 'student')!;
    expect(student.columns).toEqual(expect.arrayContaining([
      { name: 'shs_gwa', fixedPreference: 'MAX' },
      { name: 'college_gwa', fixedPreference: 'MIN' },
      { name: 'father_income' },
    ]));
  });
});
