// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import { validateApplyScholarship, validateUpdateStudent } from '../middleware/validation';
import { evaluateEligibility, EligibilitySponsorship, EligibilityStudent, IneligibleReason } from './eligibility';
import { getAllAvailableSponsorship, updateSponsorship } from './service';
import { uuidToBinary } from '../utils';
const app = require('../app').default;

const { __mockPrisma } = require('@prisma/client');

const STUDENT_ID = '11111111-2222-4333-8444-555555555555';
const SPONSORSHIP_ID = '22222222-3333-4444-8555-666666666666';
const OTHER_SPONSORSHIP_ID = '44444444-3333-4444-8555-666666666666';
const SCHOOL_ID = '33333333-4444-4555-8666-777777777777';
const OTHER_SCHOOL_ID = '55555555-4444-4555-8666-777777777777';

const student = (over: Partial<EligibilityStudent> = {}): EligibilityStudent => ({
  collegeSchoolId: SCHOOL_ID,
  hasExternalScholarship: false,
  applications: [],
  ...over,
});
const sponsorship = (over: Partial<EligibilitySponsorship> = {}): EligibilitySponsorship => ({
  id: SPONSORSHIP_ID,
  isOpen: true,
  schoolIds: [],
  allowExistingScholarship: true,
  ...over,
});
const codes = (s: EligibilityStudent, sp: EligibilitySponsorship) =>
  evaluateEligibility(s, sp).ineligibleReasons.map((r) => r.code);

describe('evaluateEligibility', () => {
  it('is eligible for an open, all-schools sponsorship once the declaration is answered', () => {
    expect(evaluateEligibility(student(), sponsorship())).toEqual({ eligible: true, ineligibleReasons: [] });
  });

  it('flags a sponsorship that is not open', () => {
    expect(codes(student(), sponsorship({ isOpen: false }))).toEqual([IneligibleReason.NOT_OPEN]);
  });

  it('asks a student with no school to complete their profile for a school-scoped sponsorship', () => {
    expect(codes(student({ collegeSchoolId: null }), sponsorship({ schoolIds: [SCHOOL_ID] })))
      .toEqual([IneligibleReason.SCHOOL_NOT_SET]);
  });

  it('flags a student from another school', () => {
    expect(codes(student({ collegeSchoolId: OTHER_SCHOOL_ID }), sponsorship({ schoolIds: [SCHOOL_ID] })))
      .toEqual([IneligibleReason.SCHOOL_MISMATCH]);
  });

  it('does not care about school for an all-schools sponsorship', () => {
    expect(codes(student({ collegeSchoolId: null }), sponsorship())).toEqual([]);
  });

  it('requires the outside-scholarship question to be answered', () => {
    expect(codes(student({ hasExternalScholarship: null }), sponsorship()))
      .toEqual([IneligibleReason.SCHOLARSHIP_DECLARATION_MISSING]);
  });

  it('blocks a declared outside scholarship when the sponsorship does not allow it', () => {
    expect(codes(student({ hasExternalScholarship: true }), sponsorship({ allowExistingScholarship: false })))
      .toEqual([IneligibleReason.HAS_EXISTING_SCHOLARSHIP]);
  });

  it('blocks a student AWARDED in another FINAS sponsorship when not allowed', () => {
    const awarded = student({ applications: [{ sponsorshipId: OTHER_SPONSORSHIP_ID, status: 'AWARDED' }] });
    expect(codes(awarded, sponsorship({ allowExistingScholarship: false })))
      .toEqual([IneligibleReason.HAS_EXISTING_SCHOLARSHIP]);
  });

  it('ignores applications elsewhere that were not awarded', () => {
    const pending = student({ applications: [{ sponsorshipId: OTHER_SPONSORSHIP_ID, status: 'PENDING_POOLING' }] });
    expect(codes(pending, sponsorship({ allowExistingScholarship: false }))).toEqual([]);
  });

  it('allows existing scholars when the sponsorship allows them', () => {
    expect(codes(student({ hasExternalScholarship: true }), sponsorship())).toEqual([]);
  });

  it('flags a sponsorship the student already applied to', () => {
    const applied = student({ applications: [{ sponsorshipId: SPONSORSHIP_ID, status: 'PENDING_POOLING' }] });
    expect(codes(applied, sponsorship())).toEqual([IneligibleReason.ALREADY_APPLIED]);
  });

  it('lists every reason that applies, each with a message', () => {
    const result = evaluateEligibility(
      student({ collegeSchoolId: null, hasExternalScholarship: null }),
      sponsorship({ isOpen: false, schoolIds: [SCHOOL_ID] }),
    );
    expect(result.eligible).toBe(false);
    expect(result.ineligibleReasons.map((r) => r.code)).toEqual([
      IneligibleReason.NOT_OPEN, IneligibleReason.SCHOOL_NOT_SET, IneligibleReason.SCHOLARSHIP_DECLARATION_MISSING,
    ]);
    result.ineligibleReasons.forEach((r) => expect(r.message).toEqual(expect.any(String)));
  });
});

// --- Service and route wiring (Prisma mocked) ---

const openSponsorshipRow = () => ({ id: uuidToBinary(SPONSORSHIP_ID), slot: 10 });
const listRow = (over: Record<string, unknown> = {}) => ({
  id: uuidToBinary(SPONSORSHIP_ID),
  name: 'CEPALCO Scholarship',
  batch_number: 1,
  allow_existing_scholarship: true,
  schools: [],
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.sponsorship.findMany.mockResolvedValue([]);
  __mockPrisma.sponsorship.findFirst.mockResolvedValue(null);
  __mockPrisma.sponsorship.count.mockResolvedValue(0);
  __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue([]);
  __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([]);
  __mockPrisma.student.findFirst.mockResolvedValue({ college_school_id: null, has_external_scholarship: false });
  __mockPrisma.student.findUnique.mockResolvedValue({ id: uuidToBinary(STUDENT_ID) });
});

describe('getAllAvailableSponsorship', () => {
  it('lists open sponsorships the student cannot apply to, disabled with a reason, instead of hiding them', async () => {
    __mockPrisma.sponsorship.findMany
      .mockResolvedValueOnce([openSponsorshipRow()]) // open-rule candidates
      .mockResolvedValueOnce([listRow({ schools: [{ school_id: uuidToBinary(SCHOOL_ID), school: { school_name: 'Xavier University' } }] })]);

    const [grant] = await getAllAvailableSponsorship(STUDENT_ID, {} as any);

    expect(grant.displayName).toBe('CEPALCO Scholarship — Batch 1');
    expect(grant.eligible).toBe(false);
    expect(grant.ineligibleReasons.map((r) => r.code)).toEqual([IneligibleReason.SCHOOL_NOT_SET]);
    // The list query is limited to open sponsorships, with no school filter.
    const listWhere = __mockPrisma.sponsorship.findMany.mock.calls[1][0].where;
    expect(listWhere.id).toEqual({ in: [uuidToBinary(SPONSORSHIP_ID)] });
    expect(listWhere.OR).toBeUndefined();
  });

  it('marks an all-schools grant eligible for a student with no school', async () => {
    __mockPrisma.sponsorship.findMany
      .mockResolvedValueOnce([openSponsorshipRow()])
      .mockResolvedValueOnce([listRow()]);

    const [grant] = await getAllAvailableSponsorship(STUDENT_ID, {} as any);

    expect(grant.eligible).toBe(true);
  });
});

describe('apply uses the same eligibility rules', () => {
  const applyErrors = async () => {
    const req: any = { body: { studentId: STUDENT_ID, sponsorshipId: SPONSORSHIP_ID }, params: {}, query: {}, headers: {}, cookies: {} };
    for (const chain of validateApplyScholarship as any[]) if (typeof chain.run === 'function') await chain.run(req);
    return validationResult(req).array().map((e: any) => e.msg);
  };

  beforeEach(() => {
    // Sponsorship exists, is open, has slots, and does not allow existing scholars.
    __mockPrisma.sponsorship.findFirst.mockResolvedValue({
      id: uuidToBinary(SPONSORSHIP_ID), allow_existing_scholarship: false, schools: [],
    });
    __mockPrisma.sponsorship.findMany.mockResolvedValue([openSponsorshipRow()]);
  });

  it('refuses a student who declared another scholarship', async () => {
    __mockPrisma.student.findFirst.mockResolvedValue({ college_school_id: null, has_external_scholarship: true });

    expect(await applyErrors()).toEqual(['This sponsorship does not accept students who already have a scholarship']);
  });

  it('refuses a student who has not answered the scholarship question', async () => {
    __mockPrisma.student.findFirst.mockResolvedValue({ college_school_id: null, has_external_scholarship: null });

    expect((await applyErrors())[0]).toContain('answer whether you currently have another scholarship');
  });

  it('refuses a student who already applied', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      { sponsorship_id: uuidToBinary(SPONSORSHIP_ID), application_status: 'PENDING_POOLING' },
    ]);

    expect(await applyErrors()).toEqual(['Student already applied']);
  });

  it('lets an eligible student apply', async () => {
    expect(await applyErrors()).toEqual([]);
  });
});

describe('GET /api/v1/public/sponsorships', () => {
  it('lists only sponsorships accepting applications', async () => {
    __mockPrisma.sponsorship.findMany
      .mockResolvedValueOnce([openSponsorshipRow()])
      .mockResolvedValueOnce([]);

    const res = await request(app).get('/api/v1/public/sponsorships');

    expect(res.status).toBe(200);
    const listWhere = __mockPrisma.sponsorship.findMany.mock.calls[1][0].where;
    expect(listWhere.id).toEqual({ in: [uuidToBinary(SPONSORSHIP_ID)] });
  });
});

describe('updateSponsorship', () => {
  it('does not reset status when a coordinator edits a sponsorship', async () => {
    __mockPrisma.sponsorship.update.mockResolvedValue({});
    const token = jwt.sign({ email: 'c@example.com', userId: STUDENT_ID }, process.env.SECRET_KEY as string);
    // The rest of the update transaction is outside this test; only the sponsorship write matters.
    const tx: any = new Proxy({}, { get: (_t, model) => (model === 'sponsorship' ? __mockPrisma.sponsorship : new Proxy({}, { get: () => jest.fn().mockResolvedValue({ count: 0 }) })) });
    __mockPrisma.$transaction.mockImplementationOnce(async (fn: any) => fn(tx));

    await updateSponsorship({
      name: 'X', sponsorId: STUDENT_ID, academicYearId: STUDENT_ID, durationFrom: '2026-01-01', durationTo: '2026-12-31',
      batchNumber: 1, limit: 1, slot: 1, fundAllocation: 1, allowancePerStudent: 1, sponsorshipSchool: [], sponsorshipRequirements: [],
      allowExistingScholarship: false,
    }, `Bearer ${token}`, SPONSORSHIP_ID).catch(() => undefined);

    const data = __mockPrisma.sponsorship.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('status');
    expect(data.allow_existing_scholarship).toBe(false);
  });
});

describe('student outside-scholarship declaration', () => {
  const updateErrors = async (body: Record<string, unknown>) => {
    const req: any = { body, params: { studentId: STUDENT_ID }, query: {}, headers: {}, cookies: {} };
    for (const chain of validateUpdateStudent as any[]) if (typeof chain.run === 'function') await chain.run(req);
    return validationResult(req).array().filter((e: any) => e.path.startsWith('hasExternal') || e.path.startsWith('externalScholarship'));
  };

  it('requires the scholarship name when the answer is yes', async () => {
    expect((await updateErrors({ hasExternalScholarship: true }))[0]?.msg).toContain('name of your other scholarship');
  });

  it('accepts yes with a name, and no without one', async () => {
    expect(await updateErrors({ hasExternalScholarship: true, externalScholarshipName: 'DOST Scholarship' })).toEqual([]);
    expect(await updateErrors({ hasExternalScholarship: false })).toEqual([]);
  });

  it('rejects an answer that is not yes/no', async () => {
    expect((await updateErrors({ hasExternalScholarship: 'maybe' }))[0]?.msg).toContain('another scholarship');
  });
});
