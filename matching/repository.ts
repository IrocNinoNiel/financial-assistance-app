import { application_stage, application_status, matching_outcome, matching_run_status, Prisma } from "@prisma/client";
import { APPLICATION_STAGE, APPLICATION_STATUS, GRANTEE_STATUSES, RecordStatus, uuidToBinary } from "../utils";

type Db = Prisma.TransactionClient;
type Id = Uint8Array<ArrayBuffer>;

/** Runs that reserve their sponsorships. */
const ACTIVE_RUN_STATUSES = [matching_run_status.DRAFT, matching_run_status.CONFIRMED];

/** The draft or confirmed run a sponsorship is in, if any. */
export const getActiveRunOfSponsorshipRepo = async (sponsorshipId: string, prisma: Db): Promise<{ id: Id; name: string } | null> => {
  const grant = await prisma.matchingRunGrant.findFirst({
    where: { sponsorship_id: uuidToBinary(sponsorshipId), run: { status: { in: ACTIVE_RUN_STATUSES } } },
    select: { run: { select: { id: true, name: true } } },
  });
  return grant?.run ?? null;
};

/**
 * Locks every sponsorship until the transaction ends. Must be the transaction's FIRST query (see
 * lockSponsorshipForAwardRepo); the fixed order keeps two runs from deadlocking each other.
 */
export const lockSponsorshipsRepo = async (tx: Db): Promise<void> => {
  await tx.$queryRaw`SELECT id FROM sponsorships ORDER BY id FOR UPDATE`;
};

const GRANT_SELECT = {
  id: true, name: true, batch_number: true, limit: true, fund_allocation: true, allowance_per_student: true,
  academic_year_id: true, allow_existing_scholarship: true,
  academicYear: { select: { academic_year_start: true, academic_year_end: true, school_term: true } },
  matchingRuns: { where: { run: { status: { in: ACTIVE_RUN_STATUSES } } }, select: { run: { select: { id: true, name: true } } } },
};

/** Sponsorships with what a run needs to know. `coordinatorId` limits them to that coordinator's. */
export const getGrantsRepo = (prisma: Db, sponsorshipIds: string[] | null, coordinatorId: string | null, withEntries: boolean): Promise<any[]> =>
  prisma.sponsorship.findMany({
    where: {
      record_status: RecordStatus.ACTIVE,
      ...(sponsorshipIds ? { id: { in: sponsorshipIds.map(uuidToBinary) } } : {}),
      ...(coordinatorId ? { coordinator_id: uuidToBinary(coordinatorId) } : {}),
    },
    select: {
      ...GRANT_SELECT,
      rankingResults: {
        where: { is_active: true },
        ...(withEntries ? { include: { entries: true, exclusions: true } } : { select: { id: true, finalized_at: true } }),
      },
    },
    orderBy: [{ name: "asc" }, { batch_number: "asc" }],
  });

export const countGranteesBySponsorshipRepo = async (prisma: Db, ids: Id[]) => {
  const counts = await prisma.sponsorshipApplication.groupBy({
    by: ["sponsorship_id"],
    where: {
      sponsorship_id: { in: ids }, application_status: { in: GRANTEE_STATUSES as unknown as application_status[] }, record_status: RecordStatus.ACTIVE,
    },
    _count: { _all: true },
  });
  return counts;
};

export const getApplicationsRepo = (prisma: Db, where: Prisma.sponsorshipApplicationWhereInput): Promise<any[]> =>
  prisma.sponsorshipApplication.findMany({
    where: { ...where, record_status: RecordStatus.ACTIVE },
    select: {
      id: true, app_id: true, student_id: true, sponsorship_id: true,
      application_stage: true, application_status: true, application_date: true,
    },
  });

export const getStudentsRepo = (prisma: Db, ids: Id[]): Promise<any[]> =>
  prisma.student.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, user_id: true, father_income: true, mother_income: true, guardian_income: true,
      shs_gwa: true, college_gwa: true, college_program_name: true, has_external_scholarship: true,
    },
  });

const WAITING = {
  application_stage: application_stage.RANKING_SELECTION,
  application_status: application_status.PENDING_RANKING_SELECTION,
};
export const isWaiting = (a: any): boolean =>
  a.application_stage === WAITING.application_stage && a.application_status === WAITING.application_status;

/** Awards one waiting application; false when it is no longer waiting. */
export const awardApplicationRepo = async (tx: Db, id: Id, awardNumber: string, userId: string): Promise<boolean> => {
  const { count } = await tx.sponsorshipApplication.updateMany({
    where: { id, ...WAITING, record_status: RecordStatus.ACTIVE },
    data: {
      application_stage: APPLICATION_STAGE.FINAS_PROPER, application_status: APPLICATION_STATUS.AWARDED,
      award_number: awardNumber, updated_by: uuidToBinary(userId),
    },
  });
  return count === 1;
};

/** Records a decline; false when the application is not (or no longer) awarded. Keeps its award number. */
export const declineApplicationRepo = async (tx: Db, id: Id, reason: string, userId: string): Promise<boolean> => {
  const { count } = await tx.sponsorshipApplication.updateMany({
    where: { id, application_status: APPLICATION_STATUS.AWARDED, record_status: RecordStatus.ACTIVE },
    data: {
      application_status: APPLICATION_STATUS.DECLINED, status_changed_at: new Date(), status_remarks: reason,
      updated_by: uuidToBinary(userId),
    },
  });
  return count === 1;
};

// --- Runs ---

const RUN_INCLUDE = {
  grants: { include: { sponsorship: { select: { name: true, batch_number: true } } } },
  overrides: { orderBy: { created_at: "asc" } },
} satisfies Prisma.matchingRunInclude;

/** A coordinator sees a run only when every sponsorship in it is theirs. */
const ownRuns = (coordinatorId: string | null) =>
  coordinatorId ? { grants: { every: { sponsorship: { coordinator_id: uuidToBinary(coordinatorId) } } } } : {};

export const getRunRepo = (prisma: Db, runId: string, coordinatorId: string | null): Promise<any | null> =>
  prisma.matchingRun.findFirst({ where: { id: uuidToBinary(runId), ...ownRuns(coordinatorId) }, include: RUN_INCLUDE });

export const listRunsRepo = async (prisma: Db, coordinatorId: string | null, offset: number, limit: number) => {
  const where = { status: { not: matching_run_status.DISCARDED }, ...ownRuns(coordinatorId) };
  const [data, total] = await Promise.all([
    prisma.matchingRun.findMany({ where, include: RUN_INCLUDE, orderBy: { created_at: "desc" }, skip: offset, take: limit }),
    prisma.matchingRun.count({ where }),
  ]);
  return { data, total };
};

export const createRunRepo = (
  tx: Db,
  run: { name: string; academicYearId: Id; userId: string },
  grants: Prisma.matchingRunGrantUncheckedCreateWithoutRunInput[],
): Promise<any> =>
  tx.matchingRun.create({
    data: {
      name: run.name, academic_year_id: run.academicYearId, created_by: uuidToBinary(run.userId), grants: { create: grants },
    },
  });

/** Moves a run to `to` only if it is still `from`; false when someone else changed it first. */
export const moveRunRepo = async (tx: Db, runId: string, from: matching_run_status, to: matching_run_status, data: Prisma.matchingRunUncheckedUpdateManyInput = {}): Promise<boolean> => {
  const { count } = await tx.matchingRun.updateMany({ where: { id: uuidToBinary(runId), status: from }, data: { status: to, ...data } });
  return count === 1;
};

export const updateRunGrantRepo = (tx: Db, runId: string, { sponsorship_id, ...data }: any): Promise<any> =>
  tx.matchingRunGrant.update({ where: { run_id_sponsorship_id: { run_id: uuidToBinary(runId), sponsorship_id } }, data });

// --- Results ---

export const replaceResultsRepo = async (tx: Db, runId: string, results: any[]): Promise<void> => {
  const run_id = uuidToBinary(runId);
  await tx.matchingResult.deleteMany({ where: { run_id } });
  await tx.matchingResult.createMany({ data: results.map((r) => ({ ...r, run_id })) });
};

export const getResultsRepo = (prisma: Db, where: Prisma.matchingResultWhereInput): Promise<any[]> =>
  prisma.matchingResult.findMany({ where, orderBy: [{ rank: "asc" }, { student_name: "asc" }] });

export const updateResultRepo = (tx: Db, id: Id, data: Prisma.matchingResultUncheckedUpdateInput): Promise<any> => tx.matchingResult.update({ where: { id }, data });

/** Takes a result off the waitlist and moves everyone behind it up by one. */
export const leaveWaitlistRepo = async (tx: Db, result: any, data: Prisma.matchingResultUncheckedUpdateInput): Promise<void> => {
  await tx.matchingResult.update({ where: { id: result.id }, data: { ...data, waitlist_position: null } });
  await tx.matchingResult.updateMany({
    where: {
      run_id: result.run_id, sponsorship_id: result.sponsorship_id, outcome: matching_outcome.WAITLISTED,
      waitlist_position: { gt: result.waitlist_position },
    },
    data: { waitlist_position: { decrement: 1 } },
  });
};

/** One student's results in confirmed (or since closed) runs, newest first. */
export const getStudentResultsRepo = (prisma: Db, studentId: Id): Promise<any[]> =>
  prisma.matchingResult.findMany({
    where: { student_id: studentId, run: { status: { in: [matching_run_status.CONFIRMED, matching_run_status.CLOSED] } } },
    include: {
      run: { select: { id: true, name: true, status: true, confirmed_at: true } },
      sponsorship: { select: { name: true, batch_number: true } },
    },
    orderBy: { run: { confirmed_at: "desc" } },
  });

// --- Overrides ---

export const createOverrideRepo = (tx: Db, runId: string, o: { sponsorshipId: string; studentId: string; reason: string; userId: string }): Promise<any> =>
  tx.matchingOverride.create({
    data: {
      run_id: uuidToBinary(runId), sponsorship_id: uuidToBinary(o.sponsorshipId), student_id: uuidToBinary(o.studentId),
      reason: o.reason, created_by: uuidToBinary(o.userId),
    },
  });

export const deleteOverrideRepo = async (tx: Db, runId: string, overrideId: string): Promise<boolean> =>
  (await tx.matchingOverride.deleteMany({ where: { id: uuidToBinary(overrideId), run_id: uuidToBinary(runId) } })).count === 1;
