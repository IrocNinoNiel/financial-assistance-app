// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { validationResult } from 'express-validator';
import { createAnnouncementValidation, validateApplyScholarship } from '../middleware/validation';
import { isSponsorshipOpen } from './service';
import { uuidToBinary } from '../utils';
import { toSponsorshipResponse } from '../utils/converter';
const app = require('../app').default;

const { __mockPrisma } = require('@prisma/client');

const USER_ID = '11111111-2222-3333-4444-555555555555';
const SPONSORSHIP_ID = '22222222-3333-4444-8555-666666666666';
const ANN_ID = '33333333-4444-4555-8666-777777777777';
const token = jwt.sign({ email: 'coord@example.com', userId: USER_ID }, process.env.SECRET_KEY as string, { expiresIn: '1h' });
const authed = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);

const sponsorshipRow = (slot: number) => ({ id: uuidToBinary(SPONSORSHIP_ID), slot });
const applicants = (count: number) =>
  __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue(
    count ? [{ sponsorship_id: uuidToBinary(SPONSORSHIP_ID), _count: { _all: count } }] : [],
  );

// Runs real validator chains and returns the error messages for one field.
const errorsFor = async (chains: any[], field: string, req: any) => {
  for (const chain of chains) if (typeof chain.run === 'function') await chain.run(req);
  return validationResult(req).array().filter((e: any) => e.path === field).map((e: any) => e.msg);
};

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: 'financial assistance coordinator' } });
  __mockPrisma.sponsorship.findMany.mockResolvedValue([]);
  __mockPrisma.sponsorship.findFirst.mockResolvedValue({ id: uuidToBinary(SPONSORSHIP_ID) });
  __mockPrisma.sponsorshipApplication.groupBy.mockResolvedValue([]);
  __mockPrisma.sponsorshipApplication.findFirst.mockResolvedValue(null);
  __mockPrisma.student.findUnique.mockResolvedValue({ id: uuidToBinary(USER_ID) });
  __mockPrisma.announcement.findFirst.mockResolvedValue(null);
});

describe('isSponsorshipOpen', () => {
  it('only considers OPEN, active sponsorships', async () => {
    await isSponsorshipOpen(SPONSORSHIP_ID);

    const where = __mockPrisma.sponsorship.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('OPEN');
    expect(where.record_status).toBe(true);
    expect(where.is_active).toBe(true);
  });

  it('is open while application-list applicants are below the slot count', async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([sponsorshipRow(3)]);
    applicants(2);

    expect(await isSponsorshipOpen(SPONSORSHIP_ID)).toBe(true);
    expect(__mockPrisma.sponsorshipApplication.groupBy.mock.calls[0][0].where.application_stage).toBe('APPLICATION_LIST');
  });

  it('is not open once the slots are used up', async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([sponsorshipRow(3)]);
    applicants(3);

    expect(await isSponsorshipOpen(SPONSORSHIP_ID)).toBe(false);
  });

  it('is not open when the sponsorship is not OPEN', async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([]);

    expect(await isSponsorshipOpen(SPONSORSHIP_ID)).toBe(false);
  });
});

describe('PATCH /api/v1/sponsorships/coordinator/:id/status', () => {
  const patch = (status: unknown) =>
    authed(request(app).patch(`/api/v1/sponsorships/coordinator/${SPONSORSHIP_ID}/status`)).send({ status });

  it('sets the status and records who changed it', async () => {
    __mockPrisma.sponsorship.update.mockResolvedValue({ id: uuidToBinary(SPONSORSHIP_ID), status: 'CLOSED' });

    const res = await patch('closed');

    expect(res.status).toBeLessThan(300);
    const args = __mockPrisma.sponsorship.update.mock.calls[0][0];
    expect(args.data.status).toBe('CLOSED');
    expect(args.data.updated_by).toEqual(uuidToBinary(USER_ID));
    expect(res.body.data).toEqual({ sponsorshipId: SPONSORSHIP_ID, status: 'CLOSED' });
  });

  it('rejects an unknown status', async () => {
    const res = await patch('PAUSED');

    expect(res.status).toBe(400);
    expect(res.text).toContain('status must be one of: OPEN, CLOSED, COMPLETED');
    expect(__mockPrisma.sponsorship.update).not.toHaveBeenCalled();
  });

  it('is not available to students', async () => {
    __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: 'student' } });

    const res = await patch('OPEN');

    expect(res.status).toBe(400);
    expect(__mockPrisma.sponsorship.update).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/v1/sponsorships/coordinator/:id/active', () => {
  const patch = (isActive: unknown) =>
    authed(request(app).patch(`/api/v1/sponsorships/coordinator/${SPONSORSHIP_ID}/active`)).send({ isActive });

  it('turns the sponsorship inactive without touching its application status', async () => {
    __mockPrisma.sponsorship.update.mockResolvedValue({ id: uuidToBinary(SPONSORSHIP_ID), is_active: false });

    const res = await patch(false);

    expect(res.status).toBeLessThan(300);
    const args = __mockPrisma.sponsorship.update.mock.calls[0][0];
    expect(args.data).toEqual({ is_active: false, updated_by: uuidToBinary(USER_ID) });
    expect(res.body.data).toEqual({ sponsorshipId: SPONSORSHIP_ID, isActive: false });
  });

  it('rejects a non-boolean value', async () => {
    const res = await patch('yes');

    expect(res.status).toBe(400);
    expect(res.text).toContain('isActive must be true or false');
    expect(__mockPrisma.sponsorship.update).not.toHaveBeenCalled();
  });

  it('is not available to students', async () => {
    __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: 'student' } });

    const res = await patch(true);

    expect(res.status).toBe(400);
    expect(__mockPrisma.sponsorship.update).not.toHaveBeenCalled();
  });
});

describe('GET /api/v1/sponsorships/coordinator filters', () => {
  it('openOnly=true limits the list to open sponsorships', async () => {
    __mockPrisma.sponsorship.findMany
      .mockResolvedValueOnce([sponsorshipRow(5)]) // open-rule candidates
      .mockResolvedValueOnce([]); // the list itself

    await authed(request(app).get('/api/v1/sponsorships/coordinator?openOnly=true'));

    const listWhere = __mockPrisma.sponsorship.findMany.mock.calls[1][0].where;
    expect(listWhere.id).toEqual({ in: [uuidToBinary(SPONSORSHIP_ID)] });
  });

  it('filters by batch_number', async () => {
    await authed(request(app).get('/api/v1/sponsorships/coordinator?batch_number=2'));

    expect(__mockPrisma.sponsorship.findMany.mock.calls.at(-1)[0].where.batch_number).toBe(2);
  });

  it('maps the legacy status=active filter to OPEN', async () => {
    await authed(request(app).get('/api/v1/sponsorships/coordinator?status=active'));

    expect(__mockPrisma.sponsorship.findMany.mock.calls[0][0].where.status).toBe('OPEN');
  });
});

describe('apply requires an open sponsorship', () => {
  // A student who has answered the outside-scholarship question, so only openness is under test.
  beforeEach(() => {
    __mockPrisma.student.findFirst.mockResolvedValue({ college_school_id: null, has_external_scholarship: false });
    __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue([]);
  });

  const applyReq = () => ({ body: { studentId: USER_ID, sponsorshipId: SPONSORSHIP_ID }, params: {}, query: {}, headers: {}, cookies: {} });

  it('refuses a sponsorship that is not open', async () => {
    expect(await errorsFor(validateApplyScholarship as any[], 'sponsorshipId', applyReq()))
      .toContain('This sponsorship is not accepting applications');
  });

  it('allows an open sponsorship', async () => {
    __mockPrisma.sponsorship.findMany.mockResolvedValue([sponsorshipRow(5)]);

    expect(await errorsFor(validateApplyScholarship as any[], 'sponsorshipId', applyReq())).toEqual([]);
  });
});

describe('announcement sponsorship must be open', () => {
  const annReq = (params: Record<string, string> = {}) => ({
    body: { title: 't', content: 'c', caption: 'c', sponsorshipId: SPONSORSHIP_ID },
    params, query: {}, headers: {}, cookies: {},
  });
  const NOT_OPEN = 'Announcements can only be linked to a sponsorship that is accepting applications';

  it('refuses a closed sponsorship on create', async () => {
    expect(await errorsFor(createAnnouncementValidation as any[], 'sponsorshipId', annReq())).toContain(NOT_OPEN);
  });

  it('allows editing an announcement whose (now closed) sponsorship is unchanged', async () => {
    __mockPrisma.announcement.findFirst.mockResolvedValue({ sponsorship_id: uuidToBinary(SPONSORSHIP_ID) });

    expect(await errorsFor(createAnnouncementValidation as any[], 'sponsorshipId', annReq({ annId: ANN_ID }))).toEqual([]);
  });

  it('refuses switching an announcement to a closed sponsorship', async () => {
    __mockPrisma.announcement.findFirst.mockResolvedValue({ sponsorship_id: null });

    expect(await errorsFor(createAnnouncementValidation as any[], 'sponsorshipId', annReq({ annId: ANN_ID }))).toContain(NOT_OPEN);
  });
});

describe('sponsorship display name', () => {
  it('shows the batch', () => {
    const res = toSponsorshipResponse({ id: uuidToBinary(SPONSORSHIP_ID), name: 'CEPALCO Scholarship', batch_number: 2 });

    expect(res.displayName).toBe('CEPALCO Scholarship — Batch 2');
  });

  it('defaults to active with an Application Closed badge unless the open rule says otherwise', () => {
    const row = { id: uuidToBinary(SPONSORSHIP_ID), name: 'S', batch_number: 1 };

    expect(toSponsorshipResponse(row)).toMatchObject({ isActive: true, applicationOpen: false, applicationStatusLabel: 'Application Closed' });
    expect(toSponsorshipResponse({ ...row, is_active: false }, [], false).isActive).toBe(false);
    expect(toSponsorshipResponse(row, [], true).applicationStatusLabel).toBe('Application Open');
  });
});
