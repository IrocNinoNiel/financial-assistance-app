import { validationResult } from 'express-validator';
import { validateSponsorship } from '../middleware/validation';

const { __mockPrisma } = require('@prisma/client');


beforeEach(() => {
  jest.clearAllMocks();
  __mockPrisma.sponsorship.findMany.mockResolvedValue([]);
});

// Runs the real validateSponsorship chains against a body and reports whether the
// `sponsorshipSchool` field produced a validation error. Only that field is under
// test; unrelated chains (name, sponsorId, academicYear) may fail with their own
// errors and are ignored.
const sponsorshipSchoolHasError = async (body: Record<string, unknown>) => {
  const req: any = { body, params: {}, query: {}, headers: {}, cookies: {} };
  for (const chain of validateSponsorship as any[]) {
    if (typeof chain.run === 'function') {
      await chain.run(req);
    }
  }
  return validationResult(req)
    .array()
    .some((e: any) => e.path === 'sponsorshipSchool');
};

describe('sponsorshipSchool validation: empty/omitted means "all schools"', () => {
  it('accepts an empty array (all schools)', async () => {
    expect(await sponsorshipSchoolHasError({ sponsorshipSchool: [] })).toBe(false);
  });

  it('accepts an omitted field (all schools)', async () => {
    expect(await sponsorshipSchoolHasError({})).toBe(false);
  });

  it('still rejects a non-empty list containing an invalid (empty-string) id', async () => {
    expect(await sponsorshipSchoolHasError({ sponsorshipSchool: [''] })).toBe(true);
  });

  it('rejects a non-array value', async () => {
    expect(await sponsorshipSchoolHasError({ sponsorshipSchool: 'not-an-array' })).toBe(true);
  });
});
