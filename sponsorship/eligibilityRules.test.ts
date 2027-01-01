process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import { validateSponsorship } from '../middleware/validation';
import { evaluateRules, hasRules, RuleCode, RuleStudent, SponsorshipRules } from './eligibility';
import { computeRanking, finalizeRanking, updateSponsorship } from './service';
import { uuidToBinary } from '../utils';

const { __mockPrisma } = require('@prisma/client');

const NO_RULES: SponsorshipRules = { maxFamilyIncome: null, minShsGwa: null, maxCollegeGwa: null, citymuns: [], requiredFiles: [] };
const rules = (over: Partial<SponsorshipRules>): SponsorshipRules => ({ ...NO_RULES, ...over });
const student = (over: Partial<RuleStudent> = {}): RuleStudent => ({
  familyIncome: 200000, shsGwa: 90, collegeGwa: 1.75, permanentCitymunId: 10, fileTypeIds: ['grades'], ...over,
});
const codes = (s: RuleStudent, r: SponsorshipRules) => evaluateRules(s, r).map((f) => f.code);

describe('evaluateRules', () => {
  it('passes everyone when a sponsorship has no rules', () => {
    expect(hasRules(NO_RULES)).toBe(false);
    expect(codes(student({ familyIncome: null, collegeGwa: null, permanentCitymunId: null }), NO_RULES)).toEqual([]);
  });

  it('accepts values exactly at the limit', () => {
    const r = rules({ maxFamilyIncome: 200000, minShsGwa: 90, maxCollegeGwa: 1.75, citymuns: [{ id: 10, name: 'X' }], requiredFiles: [{ id: 'grades', name: 'Grades' }] });
    expect(codes(student(), r)).toEqual([]);
  });

  it('reports every failed rule with its actual and required value', () => {
    const failures = evaluateRules(
      student({ familyIncome: 250000, collegeGwa: 2.5, permanentCitymunId: 11, fileTypeIds: [] }),
      rules({ maxFamilyIncome: 200000, maxCollegeGwa: 2, citymuns: [{ id: 10, name: 'X' }], requiredFiles: [{ id: 'grades', name: 'Grades' }] }),
    );
    expect(failures.map((f) => f.code)).toEqual([
      RuleCode.INCOME_TOO_HIGH, RuleCode.GRADE_TOO_LOW, RuleCode.RESIDENCY_MISMATCH, RuleCode.DOCUMENT_MISSING,
    ]);
    expect(failures[0]).toMatchObject({ actual: 250000, required: 200000 });
    expect(failures[3].message).toContain('Grades');
  });

  it('separates a blank value from a failing one', () => {
    expect(codes(student({ familyIncome: null }), rules({ maxFamilyIncome: 1 }))).toEqual([RuleCode.DATA_MISSING]);
    expect(codes(student({ permanentCitymunId: null }), rules({ citymuns: [{ id: 10, name: 'X' }] }))).toEqual([RuleCode.DATA_MISSING]);
  });

  it('with both grade rules, checks the grades a student has and needs at least one', () => {
    const both = rules({ minShsGwa: 85, maxCollegeGwa: 2 });
    expect(codes(student({ collegeGwa: null }), both)).toEqual([]);
    expect(codes(student({ shsGwa: null }), both)).toEqual([]);
    expect(codes(student({ shsGwa: null, collegeGwa: null }), both)).toEqual([RuleCode.DATA_MISSING]);
    expect(codes(student({ shsGwa: 80 }), both)).toEqual([RuleCode.GRADE_TOO_LOW]);
  });
});

const ID = { user: '11111111-2222-4333-8444-555555555555', sponsorship: '22222222-3333-4444-8555-666666666666', ana: '33333333-4444-4555-8666-777777777771', ben: '33333333-4444-4555-8666-777777777772' };
const auth = `Bearer ${jwt.sign({ email: 'c@example.com', userId: ID.user }, process.env.SECRET_KEY as string)}`;

describe('ranking with eligibility rules', () => {
  const crit = (id: string, name: string) => ({ id: uuidToBinary(id), name, label: name, data_source: 'CUSTOM_INPUT', formula_type: null, preference: 'MAX' });
  const a = crit('44444444-5555-4666-8777-888888888881', 'essay');
  const b = crit('44444444-5555-4666-8777-888888888882', 'interview');
  const applicant = (id: string, appId: string, first: string) => ({ app_id: appId, student_id: uuidToBinary(id), student: { first_name: first, middle_name: '', last_name: 'T' } });
  const ruleStudent = (id: string, income: number | null) => ({
    id: uuidToBinary(id), father_income: income, mother_income: null, guardian_income: null,
    shs_gwa: null, college_gwa: null, permanent_citymun_id: null, files: [],
  });

  beforeEach(() => {
    jest.clearAllMocks();
    __mockPrisma.sponsorshipCriteriaPairwise.findMany.mockResolvedValue([{
      sponsorship_criterion_name_a: 'essay', sponsorship_criterion_name_b: 'interview', value: 1, criterion_a: a, criterion_b: b,
    }]);
    __mockPrisma.customInputCriterion.findMany.mockImplementation(async ({ where }: any) =>
      where.student_id.in.map((student_id: Uint8Array) => ({ student_id, value: 80 })));
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([applicant(ID.ana, 'APP-1', 'Ana'), applicant(ID.ben, 'APP-2', 'Ben')]);
    __mockPrisma.sponsorship.findMany.mockResolvedValue([{ id: uuidToBinary(ID.sponsorship), max_family_income: 100000, min_shs_gwa: null, max_college_gwa: null, citymuns: [], requirements: [] }]);
    __mockPrisma.student.findMany.mockResolvedValue([ruleStudent(ID.ana, 300000), ruleStudent(ID.ben, 50000)]);
    __mockPrisma.matchingRunGrant.findFirst.mockResolvedValue(null);
    __mockPrisma.rankingResult.updateMany.mockResolvedValue({ count: 0 });
    __mockPrisma.rankingResult.create.mockImplementation(async ({ data }: any) => ({
      id: uuidToBinary(ID.user), ...data, finalized_at: new Date(), entries: data.entries.create, exclusions: data.exclusions.create,
    }));
  });

  it('leaves ineligible applicants out of the scores', async () => {
    const ranking = await computeRanking(ID.sponsorship);
    expect(ranking.results.map((r) => r.appId)).toEqual(['APP-2']);
    expect(ranking.excluded).toEqual([expect.objectContaining({ appId: 'APP-1', reasons: [expect.objectContaining({ code: 'INCOME_TOO_HIGH' })] })]);
  });

  it('cannot be finalized again while in a matching run', async () => {
    __mockPrisma.matchingRunGrant.findFirst.mockResolvedValue({ run: { name: 'Run 1' } });
    await expect(finalizeRanking(ID.sponsorship, auth)).rejects.toThrow('Run 1');
    expect(__mockPrisma.rankingResult.create).not.toHaveBeenCalled();
  });

  it('saves the reasons with the finalized ranking', async () => {
    const snapshot = await finalizeRanking(ID.sponsorship, auth);
    expect(__mockPrisma.rankingResult.create.mock.calls[0][0].data.exclusions.create).toHaveLength(1);
    expect(snapshot.excluded[0]).toMatchObject({ studentId: ID.ana, reasons: [{ code: 'INCOME_TOO_HIGH' }] });
  });
});

describe('sponsorship rule fields', () => {
  const errors = async (body: any) => {
    const req: any = { body, params: {}, query: {}, headers: {}, cookies: {} };
    for (const c of validateSponsorship as any[]) if (typeof c.run === 'function') await c.run(req);
    return validationResult(req).array().map((e: any) => e.path);
  };

  it('accepts blank rules and refuses out-of-range ones', async () => {
    __mockPrisma.citymun.count.mockResolvedValue(1);
    const fields = ['maxFamilyIncome', 'minShsGwa', 'maxCollegeGwa', 'citymunIds'];
    const bad = async (body: any) => (await errors(body)).filter((p: string) => fields.includes(p));
    expect(await bad({ maxFamilyIncome: null, minShsGwa: null, maxCollegeGwa: null, citymunIds: [] })).toEqual([]);
    expect(await bad({ maxFamilyIncome: -1, minShsGwa: 70, maxCollegeGwa: 6, citymunIds: ['x'] })).toEqual(fields);
    expect(await bad({ citymunIds: [1, 2] })).toEqual(['citymunIds']); // only one of the two exists
  });

  it('does not clear residency rules when an older client leaves the field out', async () => {
    jest.clearAllMocks();
    __mockPrisma.sponsorship.update.mockResolvedValue({});
    __mockPrisma.sponsorshipSchool.deleteMany.mockResolvedValue({});
    __mockPrisma.sponsorshipRequirement.deleteMany.mockResolvedValue({});
    __mockPrisma.sponsorship.findUnique.mockResolvedValue({ id: uuidToBinary(ID.sponsorship), sponsor_id: uuidToBinary(ID.user), coordinator_id: uuidToBinary(ID.user), academic_year_id: uuidToBinary(ID.user) });
    const payload: any = { name: 'G', sponsorId: ID.user, academicYearId: ID.user, durationFrom: '2027-01-01', durationTo: '2027-02-01' };

    await updateSponsorship(payload, auth, ID.sponsorship);
    expect(__mockPrisma.sponsorshipCitymun.deleteMany).not.toHaveBeenCalled();

    await updateSponsorship({ ...payload, citymunIds: [5] }, auth, ID.sponsorship);
    expect(__mockPrisma.sponsorshipCitymun.deleteMany).toHaveBeenCalled();
    expect(__mockPrisma.sponsorshipCitymun.createMany.mock.calls[0][0].data).toEqual([{ sponsorship_id: uuidToBinary(ID.sponsorship), citymun_id: 5 }]);
  });
});
