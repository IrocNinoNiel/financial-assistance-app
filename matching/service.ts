import { matching_outcome, matching_run_status, PrismaClient } from "@prisma/client";
import { getUserRole } from "../authentication/service";
import { createNotificationsForUsers } from "../notification/service";
import { nextAwardNumber, seatsAvailable } from "../sponsorship/award";
import { RuleCode, RuleFailure } from "../sponsorship/eligibility";
import { getAwardNumbersRepo } from "../sponsorship/repository";
import { getQualifiedOpenSponsorships } from "../sponsorship/service";
import { APPLICATION_STATUS, binaryToUuid, combinedFamilyIncome, extractUserFromToken, formatMessage, MATCHING_MESSAGES, uuidToBinary, VALIDATION_MESSAGES } from "../utils";
import { sponsorshipDisplayName } from "../utils/converter";
import { MatchCandidate, matchPriorityGreedy } from "./matcher";
import { buildAlerts, GrantOutcome, GrantSummary, isNearMiss, overallOutcome, PRECEDENCE, staffRecommendation, studentMessage } from "./recommendations";
import {
  awardApplicationRepo, countGranteesBySponsorshipRepo, createOverrideRepo, createRunRepo, declineApplicationRepo,
  deleteOverrideRepo, getApplicationsRepo, getGrantsRepo, getResultsRepo, getRunRepo, getStudentResultsRepo,
  getStudentsRepo, isWaiting, leaveWaitlistRepo, listRunsRepo, lockSponsorshipsRepo, moveRunRepo, replaceResultsRepo,
  updateResultRepo, updateRunGrantRepo,
} from "./repository";

const prisma = new PrismaClient({ log: ["warn", "error"] });
const TX = { timeout: 60000, maxWait: 10000 };

const { AWARDED, WAITLISTED, CONFLICT_SKIPPED, INELIGIBLE, EXCLUDED, DECLINED } = matching_outcome;

type Actor = { userId: string; /** null = system admin, sees every sponsorship. */ coordinatorId: string | null };

const getActor = async (authHeader: string): Promise<Actor> => {
  const { userId } = extractUserFromToken(authHeader);
  return { userId, coordinatorId: (await getUserRole(userId)) === "system admin" ? null : userId };
};

const grantName = (s: any): string => sponsorshipDisplayName(s.name, s.batch_number);
const pairKey = (sponsorshipId: Uint8Array<ArrayBuffer>, studentId: Uint8Array<ArrayBuffer>): string => `${binaryToUuid(sponsorshipId)}:${binaryToUuid(studentId)}`;
const usedSeats = async (db: any, grants: any[]): Promise<Map<string, number>> =>
  new Map((await countGranteesBySponsorshipRepo(db, grants.map((g) => g.id))).map((c: any) => [binaryToUuid(c.sponsorship_id), c._count._all]));

const seatsOf = (grant: any, used: number): number =>
  seatsAvailable({ limit: grant.limit, fund: Number(grant.fund_allocation), allowance: Number(grant.allowance_per_student), used });

/** Why a sponsorship cannot be added to a run, or null. */
const grantProblem = (grant: any, used: number): string | null => {
  if (grant.matchingRuns.length > 0) return formatMessage(VALIDATION_MESSAGES.MATCHING_RUN_ACTIVE, { name: grant.matchingRuns[0].run.name });
  if (grant.rankingResults.length === 0) return VALIDATION_MESSAGES.MATCHING_GRANT_NOT_RANKED;
  if (!(Number(grant.allowance_per_student) > 0)) return VALIDATION_MESSAGES.MATCHING_GRANT_NO_ALLOWANCE;
  if (seatsOf(grant, used) === 0) return VALIDATION_MESSAGES.MATCHING_GRANT_NO_SEATS;
  return null;
};

// ---------------------------------------------------------------------------
// Calculating a run
// ---------------------------------------------------------------------------

const HAS_EXISTING: RuleFailure = { code: RuleCode.HAS_EXISTING_SCHOLARSHIP, message: VALIDATION_MESSAGES.MATCHING_HAS_EXISTING };

/** Student ids holding a scholarship outside `grants`, and those holding one of `grants`. */
const findHolders = async (db: any, grants: any[], studentIds: Uint8Array<ArrayBuffer>[], students: Map<string, any>) => {
  const own = new Set(grants.map((g) => binaryToUuid(g.id)));
  const awards = await getApplicationsRepo(db, { student_id: { in: studentIds }, application_status: APPLICATION_STATUS.AWARDED });
  const outside = new Set<string>();
  const inside = new Set<string>();
  for (const a of awards) (own.has(binaryToUuid(a.sponsorship_id)) ? inside : outside).add(binaryToUuid(a.student_id));
  for (const [id, s] of students) if (s.has_external_scholarship) outside.add(id);
  return { inside, outside };
};

/** Calculates every outcome from the finalized rankings. Reads only; the caller holds the locks. */
const calculate = async (db: any, grants: any[], overrides: any[]) => {
  const used = await usedSeats(db, grants);
  const rankings = grants.map((g) => ({ grant: g, ranking: g.rankingResults[0] }));
  const studentIds = [...new Map<string, Uint8Array<ArrayBuffer>>(
    rankings.flatMap(({ ranking }) => [...ranking.entries, ...ranking.exclusions]).map((e: any) => [binaryToUuid(e.student_id), e.student_id]),
  ).values()];
  const [applicationRows, studentRows] = await Promise.all([
    getApplicationsRepo(db, { sponsorship_id: { in: grants.map((g) => g.id) } }),
    getStudentsRepo(db, studentIds),
  ]);
  const applications = new Map(applicationRows.map((a) => [pairKey(a.sponsorship_id, a.student_id), a]));
  const students = new Map(studentRows.map((s) => [binaryToUuid(s.id), s]));
  const holders = await findHolders(db, grants, studentIds, students);
  const overrideByPair = new Map(overrides.map((o) => [pairKey(o.sponsorship_id, o.student_id), o]));

  const rows: any[] = [];
  const rowByPair = new Map<string, any>();
  const candidates: MatchCandidate[] = [];
  const addRow = (grant: any, e: any, outcome: matching_outcome, over: any = {}) => {
    const key = pairKey(grant.id, e.student_id);
    const row = {
      sponsorship_id: grant.id, student_id: e.student_id, application_id: applications.get(key)?.id ?? null, app_id: e.app_id,
      student_name: e.student_name, rank: e.rank ?? null, score: e.score ?? null, outcome,
      waitlist_position: null, tie_broken: false, ...over,
    };
    rows.push(row);
    rowByPair.set(key, row);
  };

  for (const { grant, ranking } of rankings) {
    for (const e of ranking.exclusions) addRow(grant, e, INELIGIBLE, { reasons: e.reasons });
    for (const e of ranking.entries) {
      const key = pairKey(grant.id, e.student_id);
      const studentId = binaryToUuid(e.student_id);
      const application = applications.get(key);
      // Awarded, rejected or cancelled since the ranking was finalized: nothing left to decide.
      if (!application || !isWaiting(application)) continue;
      if (overrideByPair.has(key)) {
        addRow(grant, e, EXCLUDED, { remarks: overrideByPair.get(key).reason });
      } else if (!grant.allow_existing_scholarship && holders.outside.has(studentId)) {
        addRow(grant, e, INELIGIBLE, { reasons: [HAS_EXISTING] });
      } else {
        addRow(grant, e, WAITLISTED);
        candidates.push({
          sponsorshipId: binaryToUuid(grant.id), studentId, applicationId: binaryToUuid(application.id), rank: e.rank,
          familyIncome: combinedFamilyIncome(students.get(studentId)), appliedAt: new Date(application.application_date),
        });
      }
    }
  }

  const runGrants = grants.map((g) => {
    const usedHere = used.get(binaryToUuid(g.id)) ?? 0;
    const allowance = Number(g.allowance_per_student);
    return {
      sponsorship_id: g.id, ranking_result_id: g.rankingResults[0].id, seats: seatsOf(g, usedHere), allowance,
      budget: Math.max(Number(g.fund_allocation) - usedHere * allowance, 0),
    };
  });
  const matches = matchPriorityGreedy(
    candidates, runGrants.map((g) => ({ sponsorshipId: binaryToUuid(g.sponsorship_id), seats: g.seats, allowance: g.allowance })), holders.inside,
  );
  for (const m of matches) {
    Object.assign(rowByPair.get(`${m.sponsorshipId}:${m.studentId}`), { outcome: m.outcome, waitlist_position: m.waitlistPosition, tie_broken: m.tieBroken });
  }
  return { runGrants, results: rows };
};

/** Loads a run's sponsorships for calculating. They must still be ranked and have an allowance. */
const loadRunGrants = async (db: any, sponsorshipIds: string[]): Promise<any[]> => {
  const grants = await getGrantsRepo(db, sponsorshipIds, null, true);
  if (grants.length !== sponsorshipIds.length) throw new Error(VALIDATION_MESSAGES.MATCHING_GRANT_NOT_FOUND);
  for (const g of grants) {
    const reason = g.rankingResults.length === 0 ? VALIDATION_MESSAGES.MATCHING_GRANT_NOT_RANKED
      : !(Number(g.allowance_per_student) > 0) ? VALIDATION_MESSAGES.MATCHING_GRANT_NO_ALLOWANCE : null;
    if (reason) throw new Error(formatMessage(VALIDATION_MESSAGES.MATCHING_GRANT_UNAVAILABLE, { name: grantName(g), reason }));
  }
  return grants;
};

const sponsorshipIdsOf = (run: any): string[] => run.grants.map((g: any) => binaryToUuid(g.sponsorship_id));

/** Runs `work` with the run's sponsorships locked, if the run exists, is visible and has `status`. */
const withRun = async <T>(
  actor: Actor, runId: string, status: matching_run_status, work: (tx: any, run: any, sponsorshipIds: string[]) => Promise<T>,
): Promise<T> => {
  // A run's sponsorships never change, so they can be read before locking.
  const found = await getRunRepo(prisma, runId, actor.coordinatorId);
  if (!found) throw new Error(VALIDATION_MESSAGES.MATCHING_RUN_NOT_FOUND);
  const sponsorshipIds = sponsorshipIdsOf(found);
  return await prisma.$transaction(async (tx) => {
    await lockSponsorshipsRepo(tx);
    const run = await getRunRepo(tx, runId, actor.coordinatorId);
    if (run?.status !== status) {
      throw new Error(status === matching_run_status.DRAFT ? VALIDATION_MESSAGES.MATCHING_NOT_DRAFT : VALIDATION_MESSAGES.MATCHING_NOT_CONFIRMED);
    }
    return await work(tx, run, sponsorshipIds);
  }, TX);
};

const recalculateInside = async (tx: any, runId: string, sponsorshipIds: string[]): Promise<void> => {
  const { overrides } = await getRunRepo(tx, runId, null);
  const { runGrants, results } = await calculate(tx, await loadRunGrants(tx, sponsorshipIds), overrides);
  for (const g of runGrants) await updateRunGrantRepo(tx, runId, g);
  await replaceResultsRepo(tx, runId, results);
};

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

/** Sponsorships the user may put in a run; `reason` says why one cannot be selected now. */
export const getCandidates = async (authHeader: string) => {
  const actor = await getActor(authHeader);
  const grants = await getGrantsRepo(prisma, null, actor.coordinatorId, false);
  const used = grants.length ? await usedSeats(prisma, grants) : new Map<string, number>();
  return grants.map((g) => {
    const usedHere = used.get(binaryToUuid(g.id)) ?? 0;
    const reason = grantProblem(g, usedHere);
    return {
      sponsorshipId: binaryToUuid(g.id), name: grantName(g), academicYearId: binaryToUuid(g.academic_year_id),
      academicYear: g.academicYear ? `${g.academicYear.academic_year_start}-${g.academicYear.academic_year_end}` : null,
      schoolTerm: g.academicYear?.school_term ?? null,
      seats: Number(g.allowance_per_student) > 0 ? seatsOf(g, usedHere) : null,
      selectable: reason === null, reason,
    };
  });
};

export const createRun = async (payload: { name: string; sponsorshipIds: string[] }, authHeader: string) => {
  const actor = await getActor(authHeader);
  const ids = payload.sponsorshipIds;
  const runId = await prisma.$transaction(async (tx: any) => {
    await lockSponsorshipsRepo(tx);
    const grants = await getGrantsRepo(tx, ids, actor.coordinatorId, true);
    if (grants.length !== ids.length) throw new Error(VALIDATION_MESSAGES.MATCHING_GRANT_NOT_FOUND);
    if (new Set(grants.map((g) => binaryToUuid(g.academic_year_id))).size > 1) throw new Error(VALIDATION_MESSAGES.MATCHING_DIFFERENT_YEARS);
    const used = await usedSeats(tx, grants);
    for (const g of grants) {
      const reason = grantProblem(g, used.get(binaryToUuid(g.id)) ?? 0);
      if (reason) throw new Error(formatMessage(VALIDATION_MESSAGES.MATCHING_GRANT_UNAVAILABLE, { name: grantName(g), reason }));
    }
    const { runGrants, results } = await calculate(tx, grants, []);
    const run = await createRunRepo(tx, { name: payload.name, academicYearId: grants[0].academic_year_id, userId: actor.userId }, runGrants);
    await replaceResultsRepo(tx, binaryToUuid(run.id), results);
    return binaryToUuid(run.id);
  }, TX);
  return getRun(runId, authHeader);
};

export const recalculateRun = async (runId: string, authHeader: string) => {
  await withRun(await getActor(authHeader), runId, matching_run_status.DRAFT, (tx, _run, ids) => recalculateInside(tx, runId, ids));
  return getRun(runId, authHeader);
};

export const addOverride = async (runId: string, payload: { sponsorshipId: string; studentId: string; reason: string }, authHeader: string) => {
  const actor = await getActor(authHeader);
  await withRun(actor, runId, matching_run_status.DRAFT, async (tx, run, ids) => {
    const key = `${payload.sponsorshipId}:${payload.studentId}`;
    if (run.overrides.some((o: any) => pairKey(o.sponsorship_id, o.student_id) === key)) throw new Error(VALIDATION_MESSAGES.MATCHING_OVERRIDE_EXISTS);
    const [result] = await getResultsRepo(tx, {
      run_id: run.id, sponsorship_id: uuidToBinary(payload.sponsorshipId), student_id: uuidToBinary(payload.studentId),
    });
    if (!result || result.outcome === INELIGIBLE) throw new Error(VALIDATION_MESSAGES.MATCHING_STUDENT_NOT_IN_RUN);
    await createOverrideRepo(tx, runId, { ...payload, userId: actor.userId });
    await recalculateInside(tx, runId, ids);
  });
  return getRun(runId, authHeader);
};

export const removeOverride = async (runId: string, overrideId: string, authHeader: string) => {
  await withRun(await getActor(authHeader), runId, matching_run_status.DRAFT, async (tx, _run, ids) => {
    if (!(await deleteOverrideRepo(tx, runId, overrideId))) throw new Error(VALIDATION_MESSAGES.MATCHING_OVERRIDE_NOT_FOUND);
    await recalculateInside(tx, runId, ids);
  });
  return getRun(runId, authHeader);
};

export const discardRun = async (runId: string, authHeader: string) => {
  await withRun(await getActor(authHeader), runId, matching_run_status.DRAFT, (tx) =>
    moveRunRepo(tx, runId, matching_run_status.DRAFT, matching_run_status.DISCARDED));
  return { id: runId, status: matching_run_status.DISCARDED };
};

/** Ends a confirmed run: no more replacements, and its sponsorships can be awarded or matched again. */
export const closeRun = async (runId: string, authHeader: string) => {
  await withRun(await getActor(authHeader), runId, matching_run_status.CONFIRMED, (tx) =>
    moveRunRepo(tx, runId, matching_run_status.CONFIRMED, matching_run_status.CLOSED));
  return getRun(runId, authHeader);
};

// ---------------------------------------------------------------------------
// Confirming
// ---------------------------------------------------------------------------

/** Everything a coordinator reviewed; confirming requires it to be unchanged. */
const fingerprint = (grants: any[], results: any[]): string =>
  JSON.stringify([
    grants.map((g) => [binaryToUuid(g.sponsorship_id), binaryToUuid(g.ranking_result_id), g.seats, Number(g.allowance)].join()).sort(),
    results.map((r) => [pairKey(r.sponsorship_id, r.student_id), r.outcome, r.waitlist_position].join()).sort(),
  ]);

const awardResults = async (tx: any, results: any[], userId: string): Promise<void> => {
  const batchBySponsorship = new Map<string, number>();
  const issuedByBatch = new Map<number, string[]>();
  for (const r of results) {
    const sponsorshipId = binaryToUuid(r.sponsorship_id);
    if (!batchBySponsorship.has(sponsorshipId)) {
      const { batch_number } = await tx.sponsorship.findUnique({ where: { id: r.sponsorship_id }, select: { batch_number: true } });
      batchBySponsorship.set(sponsorshipId, batch_number);
      if (!issuedByBatch.has(batch_number)) issuedByBatch.set(batch_number, await getAwardNumbersRepo(tx, batch_number));
    }
    const batch = batchBySponsorship.get(sponsorshipId);
    const issued = issuedByBatch.get(batch);
    const awardNumber = nextAwardNumber(batch, issued);
    if (!(await awardApplicationRepo(tx, r.application_id, awardNumber, userId))) throw new Error(VALIDATION_MESSAGES.MATCHING_OUTDATED);
    issued.push(awardNumber);
  }
};

/** Notifying must never undo or fail awards that are already saved. */
const notifyStudents = async (runId: string, results: any[], names: Map<string, string>): Promise<void> => {
  try {
    const byStudent = new Map<string, any[]>();
    for (const r of results) byStudent.set(binaryToUuid(r.student_id), [...(byStudent.get(binaryToUuid(r.student_id)) ?? []), r]);
    const students = await getStudentsRepo(prisma, results.map((r) => r.student_id));
    const usersByMessage = new Map<string, string[]>();
    for (const s of students) {
      const own = (byStudent.get(binaryToUuid(s.id)) ?? []).map((r) => toGrantOutcome(r, names));
      const overall = overallOutcome(own);
      const message = overall === AWARDED || overall === WAITLISTED
        ? own.filter((g) => g.outcome === overall).map(studentMessage).join(" ")
        : MATCHING_MESSAGES.NOTIFICATION_AVAILABLE;
      usersByMessage.set(message, [...(usersByMessage.get(message) ?? []), binaryToUuid(s.user_id)]);
    }
    for (const [message, users] of usersByMessage) {
      await createNotificationsForUsers(users, MATCHING_MESSAGES.NOTIFICATION_TITLE, message, "application", runId);
    }
  } catch (err) {
    console.error("Matching run notifications failed:", err);
  }
};

const namesOf = (run: any): Map<string, string> => new Map(run.grants.map((g: any) => [binaryToUuid(g.sponsorship_id), grantName(g.sponsorship)]));

export const confirmRun = async (runId: string, authHeader: string) => {
  const actor = await getActor(authHeader);
  const { results, names } = await withRun(actor, runId, matching_run_status.DRAFT, async (tx, run, ids) => {
    const saved = await getResultsRepo(tx, { run_id: run.id });
    const now = await calculate(tx, await loadRunGrants(tx, ids), run.overrides);
    if (fingerprint(run.grants, saved) !== fingerprint(now.runGrants, now.results)) throw new Error(VALIDATION_MESSAGES.MATCHING_OUTDATED);

    await awardResults(tx, saved.filter((r) => r.outcome === AWARDED), actor.userId);
    await moveRunRepo(tx, runId, matching_run_status.DRAFT, matching_run_status.CONFIRMED, {
      confirmed_by: uuidToBinary(actor.userId), confirmed_at: new Date(),
    });
    return { results: saved, names: namesOf(run) };
  });
  await notifyStudents(runId, results, names);
  return getRun(runId, authHeader);
};

// ---------------------------------------------------------------------------
// Declines and replacements
// ---------------------------------------------------------------------------

/** For each sponsorship with a free seat, the first waitlisted student who can still take it. */
const findReplacements = async (db: any, run: any, sponsorshipIds: string[]) => {
  const waiting = (await getResultsRepo(db, { run_id: run.id, outcome: WAITLISTED })).sort((a, b) => a.waitlist_position - b.waitlist_position);
  if (waiting.length === 0) return [];
  const grants = await getGrantsRepo(db, sponsorshipIds, null, false);
  const used = await usedSeats(db, grants);
  const studentIds = waiting.map((r) => r.student_id);
  const [applicationRows, studentRows] = await Promise.all([
    getApplicationsRepo(db, { sponsorship_id: { in: grants.map((g) => g.id) }, student_id: { in: studentIds } }),
    getStudentsRepo(db, studentIds),
  ]);
  const applications = new Map(applicationRows.map((a) => [pairKey(a.sponsorship_id, a.student_id), a]));
  const holders = await findHolders(db, grants, studentIds, new Map(studentRows.map((s) => [binaryToUuid(s.id), s])));

  return grants.flatMap((grant) => {
    const sponsorshipId = binaryToUuid(grant.id);
    const freeSeats = Number(grant.allowance_per_student) > 0 ? seatsOf(grant, used.get(sponsorshipId) ?? 0) : 0;
    const next = freeSeats > 0 && waiting.find((r) => {
      const studentId = binaryToUuid(r.student_id);
      const application = applications.get(pairKey(r.sponsorship_id, r.student_id));
      return binaryToUuid(r.sponsorship_id) === sponsorshipId && application && isWaiting(application) &&
        !holders.inside.has(studentId) && (grant.allow_existing_scholarship || !holders.outside.has(studentId));
    });
    return next ? [{ sponsorshipId, sponsorshipName: grantName(grant), freeSeats, result: next }] : [];
  });
};

const toSuggestion = ({ result, ...s }: any) => ({
  ...s, studentId: binaryToUuid(result.student_id), appId: result.app_id, studentName: result.student_name,
  rank: result.rank, score: result.score, waitlistPosition: result.waitlist_position,
});

/** Students suggested for free seats of a confirmed run; nobody is awarded until staff approve. */
export const getReplacements = async (runId: string, authHeader: string) => {
  const actor = await getActor(authHeader);
  const run = await getRunRepo(prisma, runId, actor.coordinatorId);
  if (!run) throw new Error(VALIDATION_MESSAGES.MATCHING_RUN_NOT_FOUND);
  if (run.status !== matching_run_status.CONFIRMED) return [];
  return (await findReplacements(prisma, run, sponsorshipIdsOf(run))).map(toSuggestion);
};

export const declineAward = async (runId: string, payload: { sponsorshipId: string; studentId: string; reason: string }, authHeader: string) => {
  const actor = await getActor(authHeader);
  return await withRun(actor, runId, matching_run_status.CONFIRMED, async (tx, run, ids) => {
    const [result] = await getResultsRepo(tx, {
      run_id: run.id, sponsorship_id: uuidToBinary(payload.sponsorshipId), student_id: uuidToBinary(payload.studentId), outcome: AWARDED,
    });
    if (!result || !(await declineApplicationRepo(tx, result.application_id, payload.reason, actor.userId))) {
      throw new Error(VALIDATION_MESSAGES.MATCHING_NOT_AWARDED);
    }
    await updateResultRepo(tx, result.id, { outcome: DECLINED, remarks: payload.reason });
    const suggestions = await findReplacements(tx, run, ids);
    const own = suggestions.find((s) => s.sponsorshipId === payload.sponsorshipId);
    return { declined: { sponsorshipId: payload.sponsorshipId, studentId: payload.studentId }, suggestedReplacement: own ? toSuggestion(own) : null };
  });
};

export const approveReplacement = async (runId: string, payload: { sponsorshipId: string; studentId: string }, authHeader: string) => {
  const actor = await getActor(authHeader);
  const { result, names } = await withRun(actor, runId, matching_run_status.CONFIRMED, async (tx, run, ids) => {
    const next = (await findReplacements(tx, run, ids)).find((s) => s.sponsorshipId === payload.sponsorshipId)?.result;
    if (!next || binaryToUuid(next.student_id) !== payload.studentId) throw new Error(VALIDATION_MESSAGES.MATCHING_NOT_NEXT);

    await awardResults(tx, [next], actor.userId);
    await leaveWaitlistRepo(tx, next, { outcome: AWARDED, is_replacement: true });
    // One grant per student: they no longer wait for the others.
    for (const other of await getResultsRepo(tx, { run_id: run.id, student_id: next.student_id, outcome: WAITLISTED })) {
      await leaveWaitlistRepo(tx, other, { outcome: CONFLICT_SKIPPED });
    }
    return { result: { ...next, outcome: AWARDED, waitlist_position: null, is_replacement: true }, names: namesOf(run) };
  });
  await notifyStudents(runId, [result], names);
  return getRun(runId, authHeader);
};

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const toGrantOutcome = (r: any, names: Map<string, string>): GrantOutcome => ({
  sponsorshipId: binaryToUuid(r.sponsorship_id), sponsorshipName: names.get(binaryToUuid(r.sponsorship_id)), outcome: r.outcome,
  rank: r.rank, score: r.score, waitlistPosition: r.waitlist_position, tieBroken: r.tie_broken, isReplacement: r.is_replacement ?? false,
  reasons: r.reasons ?? [], remarks: r.remarks ?? null,
});

const toRunHeader = (run: any) => ({
  id: binaryToUuid(run.id), name: run.name, method: run.method, status: run.status, createdAt: run.created_at, confirmedAt: run.confirmed_at ?? null,
  sponsorships: run.grants.map((g: any) => ({ sponsorshipId: binaryToUuid(g.sponsorship_id), name: grantName(g.sponsorship) })),
});

export const listRuns = async (params: { offset?: number; limit?: number }, authHeader: string) => {
  const actor = await getActor(authHeader);
  const { data, total } = await listRunsRepo(prisma, actor.coordinatorId, params.offset ?? 0, params.limit ?? 50);
  return { data: data.map(toRunHeader), total };
};

const loadRun = async (runId: string, authHeader: string) => {
  const actor = await getActor(authHeader);
  const run = await getRunRepo(prisma, runId, actor.coordinatorId);
  if (!run) throw new Error(VALIDATION_MESSAGES.MATCHING_RUN_NOT_FOUND);
  return { run, names: namesOf(run), results: await getResultsRepo(prisma, { run_id: run.id }) };
};

type StudentRow = { studentId: string; appId: string | null; name: string; outcome: matching_outcome; recommendation: string; nearMiss: boolean; grants: GrantOutcome[]; key: Uint8Array<ArrayBuffer> };

/** Rank behind the overall outcome; unranked students last. */
const bestRank = (s: StudentRow): number => Math.min(...s.grants.filter((g) => g.outcome === s.outcome).map((g) => g.rank ?? 1e9));

const groupByStudent = (results: any[], names: Map<string, string>): StudentRow[] => {
  const groups = new Map<string, any[]>();
  for (const r of results) groups.set(binaryToUuid(r.student_id), [...(groups.get(binaryToUuid(r.student_id)) ?? []), r]);
  return [...groups].map(([studentId, own]) => {
    const grants = own.map((r) => toGrantOutcome(r, names));
    return {
      studentId, appId: own[0].app_id, name: own[0].student_name, outcome: overallOutcome(grants), recommendation: staffRecommendation(grants),
      nearMiss: grants.some(isNearMiss), grants, key: own[0].student_id,
    };
  }).sort((a, b) => PRECEDENCE.indexOf(a.outcome) - PRECEDENCE.indexOf(b.outcome) || bestRank(a) - bestRank(b) || a.name.localeCompare(b.name));
};

/**
 * A student counts once, under their overall outcome. CONFLICT_SKIPPED is the exception: those
 * students hold another grant, so they are found by having any skipped grant.
 */
const hasOutcome = (s: StudentRow, outcome: matching_outcome): boolean =>
  outcome === CONFLICT_SKIPPED ? s.grants.some((g) => g.outcome === CONFLICT_SKIPPED) : s.outcome === outcome;

export const getRun = async (runId: string, authHeader: string) => {
  const { run, names, results } = await loadRun(runId, authHeader);
  const grants: GrantSummary[] = run.grants.map((g: any) => {
    const sponsorshipId = binaryToUuid(g.sponsorship_id);
    const own = results.filter((r) => binaryToUuid(r.sponsorship_id) === sponsorshipId);
    const awarded = own.filter((r) => r.outcome === AWARDED);
    const last = awarded.reduce((max, r) => (max && max.rank >= r.rank ? max : r), null);
    return {
      sponsorshipId, sponsorshipName: names.get(sponsorshipId), seats: g.seats, awarded: awarded.length, unfilled: g.seats - awarded.length,
      waitlisted: own.filter((r) => r.outcome === WAITLISTED).length, allowance: Number(g.allowance),
      leftoverBudget: Math.round((Number(g.budget) - awarded.length * Number(g.allowance)) * 100) / 100,
      cutoff: last ? { rank: last.rank, score: last.score } : null, tieAtCutoff: own.some((r) => r.tie_broken),
    };
  });
  const students = groupByStudent(results, names);
  return {
    ...toRunHeader(run),
    grants,
    counts: { total: students.length, ...Object.fromEntries(Object.values(matching_outcome).map((o) => [o, students.filter((s) => hasOutcome(s, o)).length])) },
    overrides: run.overrides.map((o: any) => ({
      id: binaryToUuid(o.id), sponsorshipId: binaryToUuid(o.sponsorship_id), studentId: binaryToUuid(o.student_id), reason: o.reason,
      createdBy: binaryToUuid(o.created_by), createdAt: o.created_at,
    })),
    alerts: buildAlerts(grants, run.overrides.length),
  };
};

/** Adds the profile columns the results table and the CSV show. */
const withProfiles = async (rows: StudentRow[]) => {
  const profiles = new Map((await getStudentsRepo(prisma, rows.map((r) => r.key))).map((s) => [binaryToUuid(s.id), s]));
  return rows.map(({ key, ...row }) => {
    const s = profiles.get(row.studentId);
    return { ...row, program: s?.college_program_name ?? null, shsGwa: s?.shs_gwa ?? null, collegeGwa: s?.college_gwa ?? null, familyIncome: combinedFamilyIncome(s) };
  });
};

export const getRunResults = async (
  runId: string, params: { outcome?: matching_outcome; search?: string; offset?: number; limit?: number }, authHeader: string,
) => {
  const { names, results } = await loadRun(runId, authHeader);
  const search = (params.search ?? "").trim().toLowerCase();
  const rows = groupByStudent(results, names).filter((s) =>
    (!params.outcome || hasOutcome(s, params.outcome)) &&
    (!search || [s.name, s.appId ?? "", ...s.grants.map((g) => g.sponsorshipName)].some((v) => v.toLowerCase().includes(search))));
  const offset = params.offset ?? 0;
  return { data: await withProfiles(rows.slice(offset, offset + (params.limit ?? 50))), total: rows.length };
};

/** Quotes a CSV value; text a spreadsheet would run as a formula is made plain text. */
const csvCell = (value: string | number | null): string => {
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const exportRun = async (runId: string, authHeader: string): Promise<{ filename: string; buffer: Buffer }> => {
  const { names, results } = await loadRun(runId, authHeader);
  const header = ["Application ID", "Name", "Program", "SHS GWA", "College GWA", "Family Income", "Status", "Assigned Scholarship", "Rank", "TOPSIS Score", "Tie-Broken", "Recommendation"];
  const lines = (await withProfiles(groupByStudent(results, names))).map((r) => {
    // The grant behind the overall status; rank and score belong to that grant.
    const main = r.grants.find((g) => g.outcome === r.outcome);
    return [
      r.appId, r.name, r.program, r.shsGwa, r.collegeGwa, r.familyIncome, r.outcome, r.outcome === AWARDED ? main.sponsorshipName : "",
      main.rank, main.score === null ? null : main.score.toFixed(3), main.tieBroken ? "YES" : "NO", r.recommendation,
    ];
  });
  const csv = [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n");
  // The BOM makes Excel read names with accents correctly.
  return { filename: `matching-results-${runId}.csv`, buffer: Buffer.from(`\uFEFF${csv}\r\n`, "utf8") };
};

/** The logged-in student's own results. Scores, staff remarks and other students are never included. */
export const getMyResults = async (authHeader: string) => {
  const { userId } = extractUserFromToken(authHeader);
  const student = await prisma.student.findFirst({ where: { user_id: uuidToBinary(userId), record_status: true }, select: { id: true } });
  if (!student) throw new Error(VALIDATION_MESSAGES.STUDENT_NOT_FOUND);

  const runs = new Map<string, any>();
  for (const r of await getStudentResultsRepo(prisma, student.id)) {
    const runId = binaryToUuid(r.run.id);
    if (!runs.has(runId)) runs.set(runId, { runId, runName: r.run.name, confirmedAt: r.run.confirmed_at, results: [] });
    const g = toGrantOutcome(r, new Map([[binaryToUuid(r.sponsorship_id), grantName(r.sponsorship)]]));
    runs.get(runId).results.push({
      sponsorshipId: g.sponsorshipId, sponsorshipName: g.sponsorshipName, outcome: g.outcome, waitlistPosition: g.waitlistPosition,
      nearMiss: isNearMiss(g), reasons: g.reasons, message: studentMessage(g),
    });
  }

  const awards = await getApplicationsRepo(prisma, { student_id: student.id, application_status: APPLICATION_STATUS.AWARDED });
  const suggestions = runs.size > 0 && awards.length === 0 ? await getQualifiedOpenSponsorships(binaryToUuid(student.id)) : [];
  return { runs: [...runs.values()], suggestedSponsorships: suggestions };
};
