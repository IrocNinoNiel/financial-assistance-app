// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { binaryToUuid, uuidToBinary } from '../utils';
const app = require('../app').default;

// Shared Prisma mock instance (see __mocks__/@prisma/client.js).
const { __mockPrisma } = require('@prisma/client');

const sponsorId = '22222222-2222-2222-2222-222222222222';
const ownSponsorshipId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const otherSponsorshipId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

const tokenFor = (userId: string) =>
  jwt.sign({ email: 'user@example.com', userId }, process.env.SECRET_KEY as string, { expiresIn: '1h' });
const adminToken = tokenFor('11111111-1111-1111-1111-111111111111');
const sponsorToken = tokenFor(sponsorId);

const asAdmin = (req: request.Test) => req.set('Authorization', `Bearer ${adminToken}`);
const asSponsorReq = (req: request.Test) => req.set('Authorization', `Bearer ${sponsorToken}`);

const asRole = (role: string) =>
  __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: role } });

const bin = (uuid: string) => Buffer.from(uuidToBinary(uuid));

// Collects a binary response body (PDF/XLSX) into a Buffer.
const binaryParser = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const sponsorship = (overrides: any = {}) => ({
  id: bin(ownSponsorshipId),
  name: 'Tulong Dunong',
  batch_number: 2,
  sponsor_id: bin(sponsorId),
  // Differs from `limit` on purpose: seats left are counted from the award limit.
  slot: 25,
  limit: 10,
  fund_allocation: { toString: () => '500000.00' },
  allowance_per_student: { toString: () => '7500.00' },
  duration_from: new Date('2026-08-01T00:00:00+08:00'),
  duration_to: new Date('2027-05-31T00:00:00+08:00'),
  academicYear: { academic_year_start: 2026, academic_year_end: 2027, school_term: 1 },
  ...overrides,
});

const grantee = (overrides: any = {}, student: any = {}) => ({
  id: bin('33333333-3333-3333-3333-333333333333'),
  award_number: 'AWD-0001',
  application_status: 'DELISTED',
  status_changed_at: new Date('2026-10-05T00:00:00+08:00'),
  status_remarks: 'GWA below requirement',
  student: {
    id: bin('44444444-4444-4444-4444-444444444444'),
    first_name: 'Maria',
    middle_name: 'Lopez',
    last_name: 'Santos',
    extension_name: null,
    sex: 'Female',
    college_program_name: 'BS Nursing',
    college_year_level: 2,
    college_gwa: 1.5,
    father_income: 10000,
    mother_income: 5000,
    guardian_income: null,
    college_school: { school_name: 'City College' },
    permanent_barangay: { brgy_desc: 'Carmen' },
    ...student,
  },
  sponsorship: sponsorship(),
  ...overrides,
});

const errorText = (res: request.Response) => JSON.stringify(res.body);

beforeEach(() => {
  jest.clearAllMocks();
  asRole('System Admin');
  __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([]);
  __mockPrisma.sponsorshipApplication.count.mockResolvedValue(0);
  __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue([]);
  __mockPrisma.sponsorship.findMany.mockResolvedValue([]);
  __mockPrisma.academicYear.findMany.mockResolvedValue([]);
});

const granteeWhere = () => __mockPrisma.sponsorshipApplication.findMany.mock.calls[0][0].where;

describe('report access', () => {
  it.each(['Student', 'Budget Office', 'Cashier'])('forbids the %s role', async (role) => {
    asRole(role);
    const res = await asAdmin(request(app).get('/api/v1/reports/grantees'));

    expect(res.status).toBe(400);
    expect(__mockPrisma.sponsorshipApplication.findMany).not.toHaveBeenCalled();
  });

  it('requires authentication', async () => {
    const res = await request(app).get('/api/v1/reports/grantees');
    expect(res.status).not.toBe(200);
  });
});

describe('GET /api/v1/reports/grantees', () => {
  it('returns delisted grantees with remarks and delisting date', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([grantee()]);
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(1);
    __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue([
      { sponsorship_id: bin(ownSponsorshipId), _count: { _all: 1 } },
    ]);
    __mockPrisma.sponsorship.findMany.mockResolvedValue([sponsorship()]);

    const res = await asAdmin(request(app).get('/api/v1/reports/grantees').query({ type: 'delisted' }));

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.title).toBe('Delisted Grantees');
    expect(data.columns.map((c: any) => c.label)).toEqual([
      'Name of Grantee', 'Sex', 'Course', 'Year Level', 'Batch No.', 'Sponsor', 'Remarks', 'Delisted On',
    ]);
    expect(data.rows[0]).toMatchObject({
      name: 'Santos, Maria Lopez',
      sex: 'Female',
      course: 'BS Nursing',
      yearLevel: 2,
      batch: 2,
      sponsor: 'Tulong Dunong',
      statusRemarks: 'GWA below requirement',
      statusDate: '2026-10-05',
    });
    expect(data.rows[0]).not.toHaveProperty('group');
    expect(data.groups).toEqual([{ label: 'Tulong Dunong · Batch 2', count: 1 }]);
    expect(granteeWhere().application_status).toEqual({ in: ['DELISTED'] });
  });

  it('defaults to every grantee status, ordered by sponsorship, batch and name', async () => {
    await asAdmin(request(app).get('/api/v1/reports/grantees'));

    expect(granteeWhere().application_status).toEqual({ in: ['AWARDED', 'DELISTED', 'GRADUATED'] });
    expect(__mockPrisma.sponsorshipApplication.findMany.mock.calls[0][0].orderBy).toEqual([
      { sponsorship: { name: 'asc' } },
      { sponsorship: { batch_number: 'asc' } },
      { student: { last_name: 'asc' } },
      { student: { first_name: 'asc' } },
    ]);
  });

  it('includes grantees whose sponsorship overlaps the chosen academic year', async () => {
    __mockPrisma.academicYear.findMany.mockResolvedValue([
      { date_from: new Date('2026-08-01'), date_to: new Date('2026-12-20') },
      { date_from: new Date('2027-01-10'), date_to: new Date('2027-05-30') },
    ]);

    const res = await asAdmin(
      request(app).get('/api/v1/reports/grantees').query({ academic_year: '2026-2027' }),
    );

    expect(res.status).toBe(200);
    expect(__mockPrisma.academicYear.findMany.mock.calls[0][0].where).toEqual({
      academic_year_start: 2026,
      academic_year_end: 2027,
      record_status: true,
    });
    const s = granteeWhere().sponsorship;
    expect(s.duration_from).toEqual({ lte: new Date('2027-05-30') });
    expect(s.duration_to).toEqual({ gte: new Date('2026-08-01') });
  });

  it('narrows the term range to one semester', async () => {
    __mockPrisma.academicYear.findMany.mockResolvedValue([
      { date_from: new Date('2026-08-01'), date_to: new Date('2026-12-20') },
    ]);

    await asAdmin(
      request(app).get('/api/v1/reports/grantees').query({ academic_year: '2026-2027', semester: 1 }),
    );

    expect(__mockPrisma.academicYear.findMany.mock.calls[0][0].where.school_term).toBe(1);
  });

  it('rejects an academic year with no matching terms', async () => {
    const res = await asAdmin(
      request(app).get('/api/v1/reports/grantees').query({ academic_year: '2030-2031' }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('No academic year matches');
  });

  it('rejects a semester without an academic year', async () => {
    const res = await asAdmin(request(app).get('/api/v1/reports/grantees').query({ semester: 2 }));

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('academic year is required');
  });

  it.each([
    ['format', 'docx', 'Format must be'],
    ['type', 'expelled', 'Grantee type must be'],
    ['academic_year', '2026-2028', 'YYYY-YYYY'],
    ['semester', '4', 'Semester must be'],
    ['year_levels', '1,6', 'Year levels must be'],
    ['sponsorship_ids', 'not-a-uuid', 'valid UUIDs'],
  ])('rejects an invalid %s', async (param, value, message) => {
    const res = await asAdmin(request(app).get('/api/v1/reports/grantees').query({ [param]: value }));

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain(message);
  });

  it('filters by year level', async () => {
    await asAdmin(request(app).get('/api/v1/reports/grantees').query({ year_levels: '1,2' }));

    expect(granteeWhere().student).toEqual({ college_year_level: { in: [1, 2] } });
  });

  it('exports a PDF download', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([grantee()]);
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(1);

    const res = await asAdmin(
      request(app).get('/api/v1/reports/grantees').query({ type: 'delisted', format: 'pdf' }),
    ).buffer(true).parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="grantees-delisted-\d{4}-\d{2}-\d{2}\.pdf"$/);
    expect(res.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('exports an Excel download', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([grantee()]);
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(1);

    const res = await asAdmin(
      request(app).get('/api/v1/reports/grantees').query({ format: 'xlsx' }),
    ).buffer(true).parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    // XLSX files are zip archives.
    expect(res.body.subarray(0, 2).toString()).toBe('PK');
  });

  it('refuses an export over 5000 rows', async () => {
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(5001);

    const res = await asAdmin(request(app).get('/api/v1/reports/grantees').query({ format: 'pdf' }));

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('more than 5000 rows');
    expect(__mockPrisma.sponsorshipApplication.findMany).not.toHaveBeenCalled();
  });
});

describe('sponsor scoping', () => {
  beforeEach(() => asRole('Sponsor'));

  it('limits a sponsor to their own sponsorships', async () => {
    await asSponsorReq(request(app).get('/api/v1/reports/grantees'));

    expect(binaryToUuid(granteeWhere().sponsorship.sponsor_id)).toBe(sponsorId);
  });

  it("refuses a sponsor naming someone else's sponsorship", async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([
      sponsorship({ id: bin(otherSponsorshipId), sponsor_id: bin('99999999-9999-9999-9999-999999999999') }),
    ]);

    const res = await asSponsorReq(
      request(app).get('/api/v1/reports/grantees').query({ sponsorship_ids: otherSponsorshipId }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('only report on your own sponsorships');
    expect(__mockPrisma.sponsorshipApplication.findMany).not.toHaveBeenCalled();
  });

  it('accepts a sponsor naming their own sponsorship', async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([sponsorship()]);

    const res = await asSponsorReq(
      request(app).get('/api/v1/reports/grantees').query({ sponsorship_ids: ownSponsorshipId }),
    );

    expect(res.status).toBe(200);
    expect(binaryToUuid(granteeWhere().sponsorship.id.in[0])).toBe(ownSponsorshipId);
  });

  it('hides sensitive ad hoc fields from a sponsor', async () => {
    const res = await asSponsorReq(request(app).get('/api/v1/reports/adhoc/fields'));

    const keys = res.body.data.fields.map((f: any) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['sex', 'course', 'gwa', 'collegeSchool']));
    expect(keys).not.toEqual(expect.arrayContaining(['fatherIncome']));
    expect(keys).not.toContain('combinedFamilyIncome');
    expect(keys).not.toContain('permanentStreet');
    expect(keys).not.toContain('isPwd');
    expect(keys).not.toContain('emergencyContactName');
  });

  it('refuses a sensitive ad hoc field from a sponsor', async () => {
    const res = await asSponsorReq(
      request(app).post('/api/v1/reports/adhoc').send({ fields: ['gwa', 'fatherIncome'] }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('not allowed to include this report field: fatherIncome');
  });
});

describe('ad hoc report', () => {
  it('lists every field for an admin', async () => {
    const res = await asAdmin(request(app).get('/api/v1/reports/adhoc/fields'));

    const keys = res.body.data.fields.map((f: any) => f.key);
    expect(keys).toEqual(expect.arrayContaining(['fatherIncome', 'combinedFamilyIncome', 'isPwd']));
    expect(res.body.data.fixedColumns.map((c: any) => c.key)).toEqual([
      'name', 'sponsorship', 'batch', 'academicYear', 'semester', 'awardNumber', 'status',
    ]);
  });

  it('returns the fixed columns followed by the selected fields', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([grantee()]);
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(1);

    const res = await asAdmin(
      request(app)
        .post('/api/v1/reports/adhoc')
        .send({ fields: ['combinedFamilyIncome', 'permanentBarangay', 'collegeSchool', 'gwa', 'gwa'] }),
    );

    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.columns.map((c: any) => c.key)).toEqual([
      'name', 'sponsorship', 'batch', 'academicYear', 'semester', 'awardNumber', 'status',
      'combinedFamilyIncome', 'permanentBarangay', 'collegeSchool', 'gwa',
    ]);
    expect(data.rows[0]).toMatchObject({
      name: 'Santos, Maria Lopez',
      sponsorship: 'Tulong Dunong',
      academicYear: '2026-2027',
      semester: '1st Semester',
      status: 'Delisted',
      combinedFamilyIncome: 15000,
      permanentBarangay: 'Carmen',
      collegeSchool: 'City College',
      gwa: 1.5,
    });
  });

  it('rejects an unknown field', async () => {
    const res = await asAdmin(
      request(app).post('/api/v1/reports/adhoc').send({ fields: ['bloodType'] }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('Unknown report field: bloodType');
  });

  it('requires at least one field', async () => {
    const res = await asAdmin(request(app).post('/api/v1/reports/adhoc').send({ fields: [] }));

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('at least one field');
  });

  it('refuses a PDF with more than 12 columns', async () => {
    const res = await asAdmin(
      request(app)
        .post('/api/v1/reports/adhoc')
        .send({ format: 'pdf', fields: ['sex', 'course', 'gwa', 'yearLevel', 'email', 'age'] }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('at most 12 columns');
  });

  it('sorts by a selected field with empty values last', async () => {
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([
      grantee({}, { first_name: 'A', college_gwa: 2.0 }),
      grantee({}, { first_name: 'B', college_gwa: null }),
      grantee({}, { first_name: 'C', college_gwa: 1.25 }),
    ]);
    __mockPrisma.sponsorshipApplication.count.mockResolvedValue(3);

    const res = await asAdmin(
      request(app).post('/api/v1/reports/adhoc').send({ fields: ['gwa'], sort: 'gwa:desc' }),
    );

    expect(res.status).toBe(200);
    expect(res.body.data.rows.map((r: any) => r.gwa)).toEqual([2.0, 1.25, null]);
  });

  it('rejects sorting by a field outside the catalogue', async () => {
    const res = await asAdmin(
      request(app).post('/api/v1/reports/adhoc').send({ fields: ['gwa'], sort: 'password:asc' }),
    );

    expect(res.status).toBe(400);
    expect(errorText(res)).toContain('Sort must be');
  });
});

describe('GET /api/v1/reports/sponsors', () => {
  beforeEach(() => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([
      sponsorship(),
      sponsorship({ id: bin(otherSponsorshipId), name: 'Iskolar ng Bayan', batch_number: 1, slot: 25, limit: 3 }),
    ]);
    __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue([
      { sponsorship_id: bin(ownSponsorshipId), _count: { _all: 4 } },
      { sponsorship_id: bin(otherSponsorshipId), _count: { _all: 3 } },
    ]);
  });

  it('computes awarded, remaining and availability per sponsorship', async () => {
    const res = await asAdmin(request(app).get('/api/v1/reports/sponsors'));

    expect(res.status).toBe(200);
    const rows = res.body.data.rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      name: 'Iskolar ng Bayan',
      slots: 25,
      limit: 3,
      awarded: 3,
      remaining: 0,
      availability: 'Full',
    });
    expect(rows[1]).toMatchObject({
      name: 'Tulong Dunong',
      batch: 2,
      academicYear: '2026-2027',
      semester: '1st Semester',
      duration: '2026-08-01 to 2027-05-31',
      slots: 25,
      limit: 10,
      awarded: 4,
      remaining: 6,
      fundAllocation: 500000,
      allowancePerStudent: 7500,
      availability: 'Available',
    });
  });

  it('filters by availability', async () => {
    const res = await asAdmin(request(app).get('/api/v1/reports/sponsors').query({ availability: 'available' }));

    expect(res.body.data.rows.map((r: any) => r.name)).toEqual(['Tulong Dunong']);
    expect(res.body.data.totalCount).toBe(1);
  });

  it('exports the sponsors report as PDF', async () => {
    const res = await asAdmin(request(app).get('/api/v1/reports/sponsors').query({ format: 'pdf' }))
      .buffer(true)
      .parse(binaryParser);

    expect(res.status).toBe(200);
    expect(res.body.subarray(0, 4).toString()).toBe('%PDF');
  });
});
