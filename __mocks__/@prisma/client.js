// Manual mock for @prisma/client.
//
// We keep every real export (enums, the `Prisma` namespace, generated types)
// via requireActual, and swap ONLY the PrismaClient constructor for a stub.
// Services instantiate `new PrismaClient()` at module load; this makes that a
// no-op object whose model methods are jest mocks we control from tests.
// No real database connection is ever opened.
const actual = jest.requireActual('@prisma/client');

const mockPrisma = {
  sponsorship: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  sponsorshipSchool: { createMany: jest.fn(), deleteMany: jest.fn() },
  sponsorshipRequirement: { createMany: jest.fn(), deleteMany: jest.fn() },
  sponsorshipCitymun: { createMany: jest.fn(), deleteMany: jest.fn() },
  citymun: { count: jest.fn() },
  matchingRun: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  matchingRunGrant: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn() },
  matchingResult: { createMany: jest.fn(), deleteMany: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  matchingOverride: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), deleteMany: jest.fn() },
  announcement: { findMany: jest.fn(), count: jest.fn(), findFirst: jest.fn() },
  academicYear: { findMany: jest.fn() },
  sponsorshipCriteriaPairwise: { findMany: jest.fn() },
  customInputCriterion: { findFirst: jest.fn(), findMany: jest.fn() },
  criterionRequiredColumn: { findMany: jest.fn() },
  rankingResult: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  rankingResultEntry: { findFirst: jest.fn() },
  resource: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(), create: jest.fn() },
  student: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn() },
  user: {
    // `authentication` checks that the account is still active. Active by default; override to refuse.
    findUnique: jest.fn(async () => ({ password: 'hash' })),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  notification: { create: jest.fn(), createMany: jest.fn() },
  // Document Tracking System. documentTracking.test.ts backs these with an
  // in-memory store.
  dtsProcessType: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
  dtsPurpose: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
  dtsOffice: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), create: jest.fn(), update: jest.fn() },
  dtsSequence: { upsert: jest.fn() },
  dtsTrack: {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
  },
  dtsTrackHistory: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
  sponsorshipApplication: {
    findMany: jest.fn(),
    groupBy: jest.fn(),
    count: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  schedule: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  $queryRaw: jest.fn(),
  // Callback form runs the callback with the same mock instance; array form
  // resolves each promise. Mirrors how prisma.$transaction is used in services.
  $transaction: jest.fn(async (arg) =>
    typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg),
  ),
};

module.exports = {
  ...actual,
  PrismaClient: jest.fn(() => mockPrisma),
  __mockPrisma: mockPrisma,
};
