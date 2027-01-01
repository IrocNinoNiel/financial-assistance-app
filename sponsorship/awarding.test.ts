// Ensure a deterministic JWT secret BEFORE the app is required (require, not
// import, so this runs before app.ts calls dotenv.config()).
process.env.SECRET_KEY = process.env.SECRET_KEY || 'test-secret';

import request from 'supertest';
import jwt from 'jsonwebtoken';
import { uuidToBinary } from '../utils';
const app = require('../app').default;

const { __mockPrisma } = require('@prisma/client');

const USER_ID = '11111111-2222-4333-8444-555555555555';
const SPONSORSHIP_ID = '22222222-3333-4444-8555-666666666666';
const STUDENT_ID = '33333333-4444-4555-8666-777777777771';
const APPLICATION_ID = '33333333-4444-4555-8666-777777777772';
const token = jwt.sign({ email: 'coord@example.com', userId: USER_ID }, process.env.SECRET_KEY as string, { expiresIn: '1h' });

const changeStatus = (body: Record<string, unknown>) =>
  request(app)
    .put(`/api/v1/sponsorships/coordinator/students/${STUDENT_ID}/status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ sponsorshipId: SPONSORSHIP_ID, ...body });

const award = () => changeStatus({ appStage: 'RANKING_SELECTION', appStatus: 'RANKED' });
const saveAwarded = () => changeStatus({ appStage: 'FINAS_PROPER', appStatus: 'AWARDED', remarks: 'note' });

/** The student's application as it is before the request. */
const givenApplication = (application_status: string, award_number: string | null = null) =>
  __mockPrisma.sponsorshipApplication.findFirst.mockResolvedValue({
    id: uuidToBinary(APPLICATION_ID), application_status, award_number,
  });
const givenSponsorship = (limit: number, batch_number = 2) =>
  __mockPrisma.$queryRaw.mockResolvedValue([{ id: uuidToBinary(SPONSORSHIP_ID), limit, batch_number }]);
const givenGrantees = (count: number, awardNumbers: string[] = []) => {
  __mockPrisma.sponsorshipApplication.count.mockResolvedValue(count);
  __mockPrisma.sponsorshipApplication.findMany.mockResolvedValue(awardNumbers.map((award_number) => ({ award_number })));
};
const savedData = () => __mockPrisma.sponsorshipApplication.update.mock.calls[0][0].data;

beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.user.findUnique.mockResolvedValue({ role: { name: 'financial assistance coordinator' } });
  __mockPrisma.sponsorship.findFirst.mockResolvedValue({ id: uuidToBinary(SPONSORSHIP_ID) });
  __mockPrisma.student.findUnique.mockResolvedValue({ id: uuidToBinary(STUDENT_ID) });
  __mockPrisma.rankingResultEntry.findFirst.mockResolvedValue({ id: uuidToBinary(USER_ID) });
  __mockPrisma.sponsorshipApplication.update.mockResolvedValue({});
  givenApplication('PENDING_RANKING_SELECTION');
  givenSponsorship(5);
  givenGrantees(0);
  __mockPrisma.matchingRunGrant.findFirst.mockResolvedValue(null);
});

describe('who may be awarded one by one', () => {
  it('refuses AWARDED sent directly for a student outside the finalized ranking', async () => {
    __mockPrisma.rankingResultEntry.findFirst.mockResolvedValue(null);

    expect((await saveAwarded()).status).toBe(400);
    expect(__mockPrisma.sponsorshipApplication.update).not.toHaveBeenCalled();
  });

  it('refuses while the sponsorship is in a draft or confirmed matching run', async () => {
    __mockPrisma.matchingRunGrant.findFirst.mockResolvedValue({ run: { id: uuidToBinary(USER_ID), name: 'Run 1' } });

    for (const res of [await award(), await saveAwarded()]) {
      expect(res.status).toBe(400);
      expect(res.text).toContain('Run 1');
    }
    expect(__mockPrisma.matchingRunGrant.findFirst.mock.calls[0][0].where.run.status).toEqual({ in: ['DRAFT', 'CONFIRMED'] });
    expect(__mockPrisma.sponsorshipApplication.update).not.toHaveBeenCalled();
  });
});

describe('award limit', () => {
  it('refuses RANKED once the award limit is reached', async () => {
    givenSponsorship(2);
    givenGrantees(2);

    const res = await award();

    expect(res.status).toBe(400);
    expect(res.text).toContain('already reached its limit');
    expect(__mockPrisma.sponsorshipApplication.update).not.toHaveBeenCalled();
  });

  it('awards the last free seat', async () => {
    givenSponsorship(2);
    givenGrantees(1, ['AWD-002-0001']);

    expect((await award()).status).toBe(200);
    expect(savedData()).toMatchObject({ application_stage: 'FINAS_PROPER', application_status: 'AWARDED', award_number: 'AWD-002-0002' });
  });

  it('counts delisted and graduated grantees too, as the sponsors report does', async () => {
    await award();

    expect(__mockPrisma.sponsorshipApplication.count.mock.calls[0][0].where.application_status)
      .toEqual({ in: ['AWARDED', 'DELISTED', 'GRADUATED'] });
  });

  it('also applies when AWARDED is sent directly', async () => {
    givenSponsorship(2);
    givenGrantees(2);

    const res = await saveAwarded();

    expect(res.status).toBe(400);
    expect(__mockPrisma.sponsorshipApplication.update).not.toHaveBeenCalled();
  });

  it('locks the sponsorship before counting, so two awards cannot take the same seat or number', async () => {
    await award();

    const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0];
    expect(__mockPrisma.$queryRaw.mock.calls[0][0].join('?')).toMatch(/FROM sponsorships ORDER BY id FOR UPDATE/);
    expect(order(__mockPrisma.$queryRaw)).toBeLessThan(order(__mockPrisma.sponsorshipApplication.count));
  });

  it('does not check seats for changes that award nobody', async () => {
    givenSponsorship(0);

    const res = await changeStatus({ appStage: 'RANKING_SELECTION', appStatus: 'NOT_QUALIFIED', remarks: 'Below cutoff' });

    expect(res.status).toBe(200);
    expect(__mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('award numbers', () => {
  it('starts at 0001', async () => {
    await award();
    expect(savedData().award_number).toBe('AWD-002-0001');
  });

  it('continues from the highest number, not from the number of grantees', async () => {
    // Two grantees remain but 0007 was already issued: count + 1 would give 0003.
    givenGrantees(2, ['AWD-002-0007', 'AWD-002-0002']);
    await award();
    expect(savedData().award_number).toBe('AWD-002-0008');
  });

  it('compares numbers by value past 9999', async () => {
    givenSponsorship(20000);
    givenGrantees(2, ['AWD-002-9999', 'AWD-002-10000']);
    await award();
    expect(savedData().award_number).toBe('AWD-002-10001');
  });

  it('keeps the number of a student who is already awarded, even when the grant is full', async () => {
    givenApplication('AWARDED', 'AWD-002-0001');
    givenSponsorship(1);
    givenGrantees(1, ['AWD-002-0001']);

    expect((await saveAwarded()).status).toBe(200);
    expect(savedData().award_number).toBe('AWD-002-0001');
  });
});
