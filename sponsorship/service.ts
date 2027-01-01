import {
  criterionCategory,
  criterionRequiredColumn,
  customInputCriterion,
  DataSource,
  EvaluationStatus,
  FormulaType,
  Preference,
  Prisma,
  PrismaClient,
  sponsorship,
  sponsorshipCriteriaPairwise,
  sponsorshipCriterion,
} from "@prisma/client";
import {
  APPLICATION_STAGE,
  APPLICATION_STATUS,
  binaryToUuid,
  extractUserFromToken,
  SponsorshipRequest,
  TableColumnMap,
  FIXED_PREFERENCE_COLUMNS,
  uuidToBinary,
} from "../utils";
import {
  sponsorshipDisplayName,
  toApplyScholarship,
  toApplyScholarshipResponse,
  toConvertedApplicants,
  toConvertedQualifiedApplicants,
  toCriteriaPairwise,
  toCriteriaPairwiseConverted,
  toCriterionCategory,
  toCustomInputCriterion,
  toCustomInputResponse,
  toPublicSponsorshipResponse,
  toRequiredColumn,
  toSponsorReqModel,
  toSponsorSchoolModel,
  toSponsorshipCriterion,
  toSponsorshipCriteriResponse,
  toSponsorshipModel,
  toSponsorshipResponse,
  toUpdateStatusModel,
  toUpdateStatusResponse,
} from "../utils/converter";
import {
  checkIfSponsorshipExistRepo,
  checkSponsorshipIdRepo,
  createSponsorshipRepo,
  createSponsorshipRequirementRepo,
  createSponsorshipSchoolRepo,
  deleteAllSponsorshipRequirements,
  deleteAllSponsorshipSchools,
  getAllSponsorshipRepo,
  getAllPublicSponsorshipRepo,
  getAllSponsorshipRequirements,
  getAllSponsorshipSchoolRepo,
  updateSponsorshipRepo,
  getOneSponsorshipRepo,
  deleteOneSponsorshipRepo,
  applyToSponsorshipRepo,
  doesStudentAlreadyAppliedRepo,
  getAllStudentSponsorshipRepo,
  getOneStudentSponsorshipRepo,
  getAllSponsorshipStudent,
  adjustStudentEligibilityStatusRepo,
  getLastAppIdRepo,
  findAppId,
  checkBatchRepo,
  getCategoryCriterionRepo,
  checkCriterionCategoryIdRepo,
  createSponsorshipCriterionRepo,
  getAllSponsorshipCriterionRepo,
  updateSponsorshipCriterionRepo,
  getAllRequiredColumnRepo,
  updateRequiredColumnRepo,
  createManyRequiredColumnRepo,
  saveBulkPairwiseCriteriaRepo,
  deleteManyRequiredColumnRepo,
  deleteManySponsorshipCriterionRepo,
  getAllCriterionPairwiseRepo,
  updatePairwiseCriteriaRepo,
  deleteManySponsorshipPairwiseCriterion,
  getSponsorshipCriterionRepo,
  getAllSponsorshipCriterionPairwiseRepo,
  getUniqueCustomInput,
  createBulkCustomInput,
  updateCustomInput,
  getCustomInputRepo,
  checkSponsorshipCriterionCategoryIdRepo,
  getPairwiseMatrixRepo,
  getQualifiedApplicants,
  getRequiredColumn,
  getCustomInputValuesRepo,
  getStudentColumnsRepo,
  getCoordinatorIdRepo,
  lockSponsorshipRepo,
  getAllApplicantsByStageRepo,
  countGranteesRepo,
  getAwardNumbersRepo,
  lockSponsorshipForAwardRepo,
  cancelStudentApplicationRepo,
} from "./repository";
import {
  Action,
  applicants,
  Applicants,
  ApplySponsorshipRequest,
  ApplySponsorshipResponse,
  AuthPayload,
  ConvertedGetAllApplicantsByStageResult,
  Criteria,
  CriteriaPairwiseConverted,
  criterionCategoryResponse,
  CriterionCategoryWithCriterion,
  CriterionPayload,
  CriterionResponse,
  CustomInput,
  CustomInputResponse,
  DataSourceTable,
  GetAllApplicantsByStageResult,
  GetAllSponsorshipType,
  Pairwise,
  PairwiseMatrixEntry,
  PairwiseMatrixResult,
  PublicSponsorshipResponse,
  PaginatedPublicSponsorshipResponse,
  QualifiedApplicants,
  QualifiedApplicantsConverted,
  QueryParams,
  RecordStatus,
  RequiredColumns,
  SawScoreType,
  SponsorshipApplicantsWithDetails,
  SponsorshipCriteriaPairwise,
  SponsorshipCriterion,
  SponsorshipCriterionModel,
  SponsorshipResponse,
  ToSponsorshipCriteriResponse,
  UpdateStudentStatus,
  UpdateStudentStatusRequest,
} from "../utils/types";
import { getStudentCollegeSchoolRepo } from "../student/repository";
import { getOpenSponsorshipSummariesRepo, getRuleStudentsRepo, getSponsorshipRulesRepo, replaceSponsorshipCitymunsRepo, createRankingResultRepo, findOpenSponsorshipIdsRepo, getActiveRankingResultRepo, getEligibilitySponsorshipRepo, getEligibilityStudentRepo, isStudentInActiveRankingRepo, updateSponsorshipActiveRepo, updateSponsorshipStatusRepo } from "./repository";
import { Eligibility, EligibilityStudent, evaluateEligibility, evaluateRules, hasRules, missingData, RuleFailure } from "./eligibility";
import { sponsorship_status } from "@prisma/client";
import { nextAwardNumber } from "./award";
import { documentUrl } from "../file/signedLink";
import { getUserRole } from "../authentication/service";
import { TableEnum } from "../utils/constant";
import { getActiveRunOfSponsorshipRepo } from "../matching/repository";
import { getAllFileOfStudent, getBulkFileOfStudents } from "../file/service";
import { buildPairwiseMatrix, calculateAHPWeights, calculateConsistency, missingPairs, PairwiseInput, topsis } from "../utils/ranking";
import { ColumnEnum, formatMessage, GRANTEE_STATUSES, VALIDATION_MESSAGES } from "../utils/constant";
import { Console } from "console";
const prisma = new PrismaClient({
  log: ["query", "info", "warn", "error"],
});

const progressionMap = {
  [APPLICATION_STAGE.POOLING]: {
    COMPLETE: {
      nextStage: APPLICATION_STAGE.APPLICATION_LIST,
      nextStatus: APPLICATION_STATUS.PENDING_APPLICATION_LIST,
    },
  },
  [APPLICATION_STAGE.APPLICATION_LIST]: {
    APPROVED: {
      nextStage: APPLICATION_STAGE.RANKING_SELECTION,
      nextStatus: APPLICATION_STATUS.PENDING_RANKING_SELECTION,
    },
  },
  [APPLICATION_STAGE.RANKING_SELECTION]: {
    RANKED: {
      nextStage: APPLICATION_STAGE.FINAS_PROPER,
      nextStatus: APPLICATION_STATUS.AWARDED,
    },
  },
};

export const createSponsorship = async (
  payload: SponsorshipRequest,
  authHeader: any
): Promise<SponsorshipResponse> => {
  const userDetails = extractUserFromToken(authHeader);
  const userId = userDetails.userId;

  return await prisma.$transaction(async (prisma) => {
    const data: Prisma.sponsorshipUncheckedCreateInput = toSponsorshipModel(
      payload,
      userId
    );
    const sponsorship: Prisma.sponsorshipUncheckedCreateInput =
      await createSponsorshipRepo(data, prisma); // Pass `prisma` to use transaction
    const sponsorshipId = binaryToUuid(sponsorship.id);

    // Create Sponsorship School data
    if (payload.sponsorshipSchool?.length) {
      const convertedSponSchool: Prisma.sponsorshipSchoolUncheckedCreateInput[] =
        toSponsorSchoolModel(
          payload.sponsorshipSchool,
          binaryToUuid(sponsorship.id)
        );
      await createSponsorshipSchoolRepo(convertedSponSchool, prisma);
    }

    // Create Sponsorship Requirements data
    if (payload.sponsorshipRequirements?.length) {
      const convertedSponReq: Prisma.sponsorshipRequirementUncheckedCreateInput[] =
        toSponsorReqModel(
          payload.sponsorshipRequirements,
          binaryToUuid(sponsorship.id)
        );
      await createSponsorshipRequirementRepo(convertedSponReq, prisma);
    }

    if (payload.citymunIds?.length) {
      await replaceSponsorshipCitymunsRepo(sponsorshipId, payload.citymunIds, prisma);
    }

    const sponsorshipData = await getOneSponsorshipRepo(sponsorshipId, prisma);
    return toSponsorshipResponse(sponsorshipData);
  }, {
    timeout: 30000 // in milliseconds
  });
};

const groupFilesByStudent = (files: any[]): Record<string, any[]> => {
  const byStudent: Record<string, any[]> = {};
  for (const file of files) {
    (byStudent[binaryToUuid(file.student_id)] ??= []).push({
      name: file.file_name,
      fileUrl: documentUrl(file.file_name),
      fileType: file.fileType.name,
    });
  }
  return byStudent;
};

/** True when the sponsorship exists and is handled by another coordinator. */
export const isOtherCoordinatorsSponsorship = async (sponsorshipId: string, userId: string): Promise<boolean> => {
  const coordinatorId = await getCoordinatorIdRepo(sponsorshipId, prisma);
  return !!coordinatorId && binaryToUuid(coordinatorId) !== userId.toLowerCase();
};

export const applyToSponsorship = async (
  payload: ApplySponsorshipRequest,
  authHeader: any
): Promise<ApplySponsorshipResponse> => {
  const userDetails = extractUserFromToken(authHeader);
  const userId = userDetails.userId;

  return await prisma.$transaction(async (prisma) => {
    // Applications to one sponsorship run one at a time, so a double click cannot apply twice and
    // two students cannot get the same number.
    await lockSponsorshipRepo(payload.sponsorshipId, prisma);
    if (await doesStudentAlreadyAppliedRepo(payload.studentId, payload.sponsorshipId, prisma as any)) {
      throw new Error(VALIDATION_MESSAGES.STUDENT_ALREADY_APPLIED);
    }
    const appId = await generateAppId(payload.sponsorshipId, prisma);
    const apply: Prisma.sponsorshipApplicationUncheckedCreateInput =
      toApplyScholarship(payload, appId, userId);
    const data: any = await applyToSponsorshipRepo(apply, prisma);
    return toApplyScholarshipResponse(data);
  }, {
    timeout: 30000 // in milliseconds
  });
};

export const checkRemainingSlot = async (
  payload: ApplySponsorshipRequest
): Promise<boolean> => {

  const sponsorshipId = uuidToBinary(payload.sponsorshipId);
  const sponsorship = await prisma.sponsorship.findUnique({
    where: { id: sponsorshipId },
    select: { slot: true },
  });

  const currentApplicantsCount = await prisma.sponsorshipApplication.count({
    where: { 
      sponsorship_id: sponsorshipId,
      application_stage: APPLICATION_STAGE.APPLICATION_LIST,
    },
  });
  
  return currentApplicantsCount >= sponsorship.slot;
};

export const cancelStudentApplication = async (
  studentId: string,
  sponsorshipId: string
): Promise<void> => {
  const app = await prisma.sponsorshipApplication.findFirst({
    where: {
      student_id: uuidToBinary(studentId),
      sponsorship_id: uuidToBinary(sponsorshipId),
      record_status: RecordStatus.ACTIVE,
    },
    select: { application_stage: true },
  });

  if (!app) {
    throw new Error("APPLICATION_NOT_FOUND");
  }

  if (app.application_stage !== APPLICATION_STAGE.POOLING) {
    throw new Error("CANNOT_CANCEL_APPLICATION");
  }

  await cancelStudentApplicationRepo(studentId, sponsorshipId, prisma);
};

export const getAllStudentSponsorship = async (
  studentId: string,
  authHeader: any,
  params: QueryParams
): Promise<{ data: ApplySponsorshipResponse[]; total: number }> => {
  const userDetails = extractUserFromToken(authHeader);
  const { data, total } = await getAllStudentSponsorshipRepo(studentId, params, prisma);

  if (!data || data.length === 0) {
    return { data: [], total: 0 };
  }

  const studentFiles: any[] = await getAllFileOfStudent(studentId);

  return {
    data: data.map((e) => toApplyScholarshipResponse(e, studentFiles)),
    total,
  };
};

export const getOneStudentSponsorship = async (
  sponsorshipId: string,
  authHeader: any
): Promise<ApplySponsorshipResponse> => {
  const userDetails = extractUserFromToken(authHeader);
  const userId = userDetails.userId;
  const data: any = await getOneStudentSponsorshipRepo(sponsorshipId, userId, prisma);
  if (!data) throw new Error(VALIDATION_MESSAGES.APPLICATION_NOT_FOUND);
  const studentFiles: any[] = await getAllFileOfStudent(binaryToUuid(data.student_id));

  return toApplyScholarshipResponse(data, studentFiles);
};

export const updateSponsorship = async (
  payload: SponsorshipRequest,
  authHeader: any,
  sponsorshipId: string
): Promise<SponsorshipResponse> => {
  const userDetails = extractUserFromToken(authHeader);
  const userId = userDetails.userId;

  return await prisma.$transaction(async (prisma) => {
    // Status is changed only through PATCH .../status: editing must not reopen a closed sponsorship.
    // The coordinator stays the same too: an admin's edit must not take the sponsorship over.
    const { status, coordinator_id, created_by, ...data } = toSponsorshipModel(payload, userId);
    await updateSponsorshipRepo(sponsorshipId, data, prisma);

    // delete school and requirements inside that sponsor
    await deleteAllSponsorshipSchools(sponsorshipId, prisma);
    await deleteAllSponsorshipRequirements(sponsorshipId, prisma);

    // Left out (e.g. by an older client) = keep the residency rule as it is.
    if (payload.citymunIds !== undefined) {
      await replaceSponsorshipCitymunsRepo(sponsorshipId, payload.citymunIds ?? [], prisma);
    }

    // create SponsorshipSchool data
    if (payload.sponsorshipSchool && payload.sponsorshipSchool.length > 0) {
      const convertedSponSchool: Prisma.sponsorshipSchoolUncheckedCreateInput[] =
        toSponsorSchoolModel(payload.sponsorshipSchool, sponsorshipId);
      await createSponsorshipSchoolRepo(convertedSponSchool, prisma);
    }

    // create Sponsorship Requirements data
    if (
      payload.sponsorshipRequirements &&
      payload.sponsorshipRequirements.length > 0
    ) {
      const convertedSponReq: Prisma.sponsorshipRequirementUncheckedCreateInput[] =
        toSponsorReqModel(payload.sponsorshipRequirements, sponsorshipId);
      await createSponsorshipRequirementRepo(convertedSponReq, prisma);
    }

    const sponsorshipData = await getOneSponsorshipRepo(sponsorshipId, prisma);
    return toSponsorshipResponse(sponsorshipData);
  }, {
    timeout: 30000 // in milliseconds
  });
};

export const getAllSponsorship = async (
  authHeader: string,
  params: QueryParams
): Promise<SponsorshipResponse[]> => {
  // check if student or sponsor
  const userDetails: { email: string; userId: string } =
    extractUserFromToken(authHeader);
  const userId: string = userDetails.userId;

  const isAdmin = (await getUserRole(userId)) === "system admin";
  const whereCondition: any = {
    ...(isAdmin ? {} : { coordinator_id: uuidToBinary(userId) }),
    record_status: RecordStatus.ACTIVE,
  };

  const openIds = await openIdSet(whereCondition);
  if (params.openOnly) {
    whereCondition.id = { in: [...openIds].map(uuidToBinary) };
  }

  const data: GetAllSponsorshipType[] = await getAllSponsorshipRepo(
    whereCondition,
    prisma,
    params
  );
  console.log("Get all sponsorship success");

  //get all student files
  const studentIds: string[] = [];
  data.forEach((item: GetAllSponsorshipType) => {
    if (item.sponsorshipApplication) {
      item.sponsorshipApplication.forEach((app) => {
        studentIds.push(binaryToUuid(app.student.id));
      });
    }
  });

  const bulkFiles = await getBulkFileOfStudents(studentIds);

  const filesByStudent = groupFilesByStudent(bulkFiles);

  const result = data.map((item: GetAllSponsorshipType) => {
    if (item.sponsorshipApplication) {
      item.sponsorshipApplication.forEach((app) => {
        app.student.files = filesByStudent[binaryToUuid(app.student.id)] || [];
      });
    }
    return toSponsorshipResponse(item, [], openIds.has(binaryToUuid(item.id)));
  });

  return result;
};

/**
 * Every sponsorship accepting applications, each marked with whether this student may apply and,
 * if not, why (school, profile, existing scholarship, already applied). Nothing is hidden, so a
 * student always sees what to do next.
 */
export const getAllAvailableSponsorship = async (
  studentId: string,
  params: QueryParams
): Promise<(SponsorshipResponse & Eligibility)[]> => {
  const [student, openIds] = await Promise.all([
    loadEligibilityStudent(studentId),
    findOpenSponsorshipIdsRepo(prisma),
  ]);

  const whereCondition: any = { record_status: RecordStatus.ACTIVE, id: { in: openIds } };
  const data = await getAllSponsorshipRepo(whereCondition, prisma, params);

  return data.map((item) => ({
    ...toSponsorshipResponse(item, [], true),
    ...evaluateEligibility(student, {
      id: binaryToUuid(item.id),
      isOpen: true,
      schoolIds: (item.schools ?? []).map((s: any) => binaryToUuid(s.school_id)),
      allowExistingScholarship: item.allow_existing_scholarship ?? true,
    }),
  }));
};

const loadEligibilityStudent = async (studentId: string): Promise<EligibilityStudent> => {
  const { student, applications } = await getEligibilityStudentRepo(studentId, prisma);
  return {
    collegeSchoolId: student?.college_school_id ? binaryToUuid(student.college_school_id) : null,
    hasExternalScholarship: student?.has_external_scholarship ?? null,
    applications: (applications ?? []).map((a: any) => ({
      sponsorshipId: binaryToUuid(a.sponsorship_id),
      status: a.application_status,
    })),
  };
};

/** Open sponsorships a student could apply to now and whose eligibility rules they already pass. */
export const getQualifiedOpenSponsorships = async (studentId: string): Promise<{ sponsorshipId: string; name: string }[]> => {
  const [student, openIds, ruleStudents] = await Promise.all([
    loadEligibilityStudent(studentId),
    findOpenSponsorshipIdsRepo(prisma),
    getRuleStudentsRepo([studentId], prisma),
  ]);
  const ruleStudent = ruleStudents.get(studentId.toLowerCase());
  if (openIds.length === 0 || !ruleStudent) return [];
  const [sponsorships, rules] = await Promise.all([
    getOpenSponsorshipSummariesRepo(openIds as Uint8Array<ArrayBuffer>[], prisma),
    getSponsorshipRulesRepo(openIds.map(binaryToUuid), prisma),
  ]);
  return sponsorships
    .filter((s) => {
      const id = binaryToUuid(s.id);
      const { eligible } = evaluateEligibility(student, {
        id, isOpen: true, schoolIds: s.schools.map((x: any) => binaryToUuid(x.school_id)),
        allowExistingScholarship: s.allow_existing_scholarship ?? true,
      });
      return eligible && evaluateRules(ruleStudent, rules.get(id)).length === 0;
    })
    .map((s) => ({ sponsorshipId: binaryToUuid(s.id), name: sponsorshipDisplayName(s.name, s.batch_number) }));
};

/** The same eligibility rules the grants list shows, for one student and one sponsorship. */
export const checkEligibility = async (studentId: string, sponsorshipId: string): Promise<Eligibility> => {
  const [student, sponsorship, isOpen] = await Promise.all([
    loadEligibilityStudent(studentId),
    getEligibilitySponsorshipRepo(sponsorshipId, prisma),
    isSponsorshipOpen(sponsorshipId),
  ]);
  return evaluateEligibility(student, {
    id: sponsorshipId,
    isOpen: isOpen && !!sponsorship,
    schoolIds: (sponsorship?.schools ?? []).map((s: any) => binaryToUuid(s.school_id)),
    allowExistingScholarship: sponsorship?.allow_existing_scholarship ?? true,
  });
};

export const getAllPublicSponsorship = async (
  params: QueryParams
): Promise<PaginatedPublicSponsorshipResponse> => {
  const { data, total } = await getAllPublicSponsorshipRepo(prisma, params);
  const openIds = data.length
    ? await openIdSet({ id: { in: data.map((item) => item.id) } })
    : new Set<string>();
  return {
    data: data.map((item) => toPublicSponsorshipResponse(item, openIds.has(binaryToUuid(item.id)))),
    total,
  };
};

export const getOneSponsorship = async (
  sponsorshipId: string
): Promise<SponsorshipResponse> => {
  const data: GetAllSponsorshipType = await getOneSponsorshipRepo(
    sponsorshipId,
    prisma
  );

  //get all student files
  const studentIds = [];
  if (data.sponsorshipApplication) {
    data.sponsorshipApplication.forEach((app) => {
      studentIds.push(binaryToUuid(app.student.id));
    });
  }

  const bulkFiles = await getBulkFileOfStudents(studentIds);

  const filesByStudent = groupFilesByStudent(bulkFiles);

  if (data.sponsorshipApplication) {
    data.sponsorshipApplication.forEach((app) => {
      app.student.files = filesByStudent[binaryToUuid(app.student.id)] || [];
    });
  }

  const pairwiseData: SponsorshipCriteriaPairwise[] = await getAllSponsorshipCriterionPairwiseRepo(sponsorshipId, prisma);

  const applicationOpen = await isSponsorshipOpen(sponsorshipId);

  return { ...toSponsorshipResponse(data, pairwiseData, applicationOpen), consistency: summarizeConsistency(pairwiseData) };
};

/** Consistency of the saved comparisons, for the criteria screen's badge. Null when none are saved. */
const summarizeConsistency = (pairwise: SponsorshipCriteriaPairwise[]): SponsorshipResponse['consistency'] => {
  if (!pairwise || pairwise.length === 0) return null;
  const pairs: PairwiseInput[] = pairwise.map((p: any) => ({
    criteriaNameA: p.sponsorship_criterion_name_a,
    criteriaNameB: p.sponsorship_criterion_name_b,
    value: p.value,
  }));
  const names = Array.from(new Set(pairs.flatMap((p) => [p.criteriaNameA, p.criteriaNameB])));
  const complete = missingPairs(names, pairs).length === 0;
  const result = calculateConsistency(buildPairwiseMatrix(names, pairs), names);
  return {
    complete,
    cr: result.cr,
    isConsistent: complete && result.isConsistent,
    worstPair: result.worstPair,
    weights: Object.fromEntries(names.map((n, i) => [n, result.weights[i]])),
  };
};

/** While a sponsorship is in a draft or confirmed matching run, only that run may award it. */
const assertNotInMatchingRun = async (sponsorshipId: string, prisma: any): Promise<void> => {
  const run = await getActiveRunOfSponsorshipRepo(sponsorshipId, prisma);
  if (run) throw new Error(formatMessage(VALIDATION_MESSAGES.MATCHING_RUN_ACTIVE, { name: run.name }));
};

export const adjustStudentEligibilityStatus = async (
  studentId: string,
  details: UpdateStudentStatusRequest,
  authHeader: string
) => {
  const userDetails = extractUserFromToken(authHeader);
  const userId = userDetails.userId;

  // Awarding from the ranking stage must follow a finalized (frozen) ranking that includes
  // this student, so every award can be traced back to a saved result.
  if (details.appStage == APPLICATION_STAGE.RANKING_SELECTION && details.appStatus == APPLICATION_STATUS.RANKED) {
    if (!(await isStudentInActiveRankingRepo(details.sponsorshipId, studentId, prisma))) {
      throw new Error(VALIDATION_MESSAGES.RANKING_NOT_FINALIZED);
    }
  }

  const next = progressionMap[details.appStage]?.[details.appStatus];
  if (next) {
    details.appStage = next.nextStage;
    details.appStatus = next.nextStatus;
  }

  const isAward = details.appStage == APPLICATION_STAGE.FINAS_PROPER && details.appStatus == APPLICATION_STATUS.AWARDED;

  return await prisma.$transaction(async (prisma) => {
    // Awards run one at a time, so two cannot take the same seat or number.
    const sponsorship = isAward ? await lockSponsorshipForAwardRepo(details.sponsorshipId, prisma) : null;
    const app = await findAppId(prisma, studentId, details.sponsorshipId);
    // Keep a number that was already issued: re-saving an awarded student must not change it.
    let awardNumber: string | null = app.award_number ?? null;

    if (isAward) {
      if (!sponsorship) throw new Error(VALIDATION_MESSAGES.SPONSORSHIP_ID_NOT_FOUND);

      // A current grantee already holds a seat.
      const needsSeat = !GRANTEE_STATUSES.includes(app.application_status);
      if (needsSeat) {
        // Also covers AWARDED sent directly, which skips the RANKED check above.
        if (!(await isStudentInActiveRankingRepo(details.sponsorshipId, studentId, prisma))) {
          throw new Error(VALIDATION_MESSAGES.RANKING_NOT_FINALIZED);
        }
        await assertNotInMatchingRun(details.sponsorshipId, prisma);
        if ((await countGranteesRepo(prisma, details.sponsorshipId)) >= sponsorship.limit) {
          throw new Error(VALIDATION_MESSAGES.LIMIT_REACHED);
        }
      }
      awardNumber ??= nextAwardNumber(sponsorship.batch_number, await getAwardNumbersRepo(prisma, sponsorship.batch_number));
    }

    const converted: UpdateStudentStatus = toUpdateStatusModel(
      details,
      studentId,
      userId,
      awardNumber
    );
    await adjustStudentEligibilityStatusRepo(
      converted,
      binaryToUuid(app.id),
      prisma
    );

    const response = toUpdateStatusResponse(converted);
    return response;
  }, {
    timeout: 30000 // in milliseconds
  });
};

export const deleteOneSponsorship = async (sponsorshipId: string) => {
  await deleteOneSponsorshipRepo(sponsorshipId, prisma);
};

export const checkIfSponsorshipExist = async (
  name: string,
  batchNumber: number,
  sponsorshipId: any
): Promise<boolean> => {
  return await checkIfSponsorshipExistRepo(
    name,
    batchNumber,
    sponsorshipId,
    prisma
  );
};

export const checkSponsorshipId = async (
  sponsorshipId: string
): Promise<boolean> => {
  return await checkSponsorshipIdRepo(sponsorshipId, prisma);
};

export const doesStudentAlreadyApplied = async (
  studentId: string,
  sponsorshipId: string
): Promise<boolean> => {
  return await doesStudentAlreadyAppliedRepo(studentId, sponsorshipId, prisma);
};

export const checkBatch = async (
  batchNo: number,
  sponsorshipId: string
): Promise<boolean> => {
  return await checkBatchRepo(batchNo, sponsorshipId, prisma);
};

export const getCategoryCriterion = async (): Promise<
  criterionCategoryResponse[]
> => {
  const result: CriterionCategoryWithCriterion[] =
    await getCategoryCriterionRepo(prisma);
  return result.map((e) => toCriterionCategory(e));
};

export const checkCriterionCategoryId = async (
  criterionCategoryId: string
): Promise<boolean> => {
  return checkCriterionCategoryIdRepo(criterionCategoryId, prisma);
};

export const getDataSources = async(): Promise<DataSourceTable[]> => {

  const structuredData = Object.entries(TableColumnMap).map(([tableName, columns]) => ({
    name: tableName,
    columns: columns.map(column => ({
      name: column,
      ...(FIXED_PREFERENCE_COLUMNS[column] ? { fixedPreference: FIXED_PREFERENCE_COLUMNS[column] } : {}),
    }))
  }));
  return structuredData;
}

export const bulkUpsertCustomInput = async(payload: CustomInput[], authHeader: string): Promise<CustomInputResponse[]> => {
  return await prisma.$transaction(async (prisma: PrismaClient) => {
    const bulkCreateData: Prisma.customInputCriterionUncheckedCreateInput[] = [];
    const updatePromises: Promise<void>[] = [];
    const userDetails = extractUserFromToken(authHeader);
    const userId = userDetails.userId;

    for (const item of payload) { 
      const existing = await getUniqueCustomInput(item.studentId, item.sponsorshipCriterionId, item.sponsorshipId, prisma);
      const converted: Prisma.customInputCriterionUncheckedCreateInput = toCustomInputCriterion( item, userId );

      if(existing){
        updatePromises.push(
          updateCustomInput(
            converted,
            item.studentId,
            item.sponsorshipCriterionId,
            item.sponsorshipId,
            prisma
          )
        );
      } else {
        bulkCreateData.push(converted);
      }
    }

    if(bulkCreateData.length > 0) {
      await createBulkCustomInput( bulkCreateData, prisma );
    }

    if (updatePromises.length > 0) {
      await Promise.all(updatePromises);
    }

    const result: customInputCriterion[] = await getCustomInputRepo( payload[0].sponsorshipCriterionId, payload[0].sponsorshipId, "",
      null, prisma );

    return result.map(e => toCustomInputResponse(e));
  }, {
    timeout: 30000 // in milliseconds
  });
}


export const checkSponsorshipCriterionCategoryId = async ( criterionId: string ): Promise<boolean> => {
  return await checkSponsorshipCriterionCategoryIdRepo( criterionId, prisma );
}

export const getAllCriterionCustomInputValue = async( params: QueryParams ): Promise<CustomInputResponse[]> => {
  const studentId: string = params.studentId ? params.studentId : "";
  const result: customInputCriterion[] = await getCustomInputRepo( params.sponsorshipCriterionId, params.sponsorshipId, studentId,  params, prisma );
  return result.map(e => toCustomInputResponse(e));
}

export type RankingCriterion = {
  id: string;
  name: string;
  label: string;
  preference: Preference;
  /** AHP weight (sums to 1 across criteria). */
  weight: number;
};

export type RankingRow = SawScoreType & { appId: string };

/** An applicant left out of the ranking: fails an eligibility rule or has no value for a criterion. */
export type ExcludedApplicant = {
  studentId: string;
  appId: string;
  name: string;
  reasons: RuleFailure[];
};

export type RankingComputation = {
  sponsorshipId: string;
  criteria: RankingCriterion[];
  consistency: { n: number; lambdaMax: number; ci: number; ri: number; cr: number };
  results: RankingRow[];
  /** Not ranked and not part of anyone else's score. */
  excluded: ExcludedApplicant[];
};

/**
 * Runs AHP + TOPSIS for the applicants waiting in RANKING_SELECTION. Refuses to rank when the
 * pairwise comparisons are missing, incomplete or inconsistent (CR > 0.10).
 */
export const computeRanking = async (sponsorshipId: string): Promise<RankingComputation> => {
  const entries: PairwiseMatrixEntry[] = await getPairwiseMatrixRepo(sponsorshipId, prisma);
  if (entries.length === 0) {
    throw new Error(VALIDATION_MESSAGES.RANKING_NO_CRITERIA);
  }

  // Each criterion keeps its OWN data source / formula / preference, whichever side of a pair
  // it first appears on.
  const byName = new Map<string, CriteriaPairwiseConverted & { label: string }>();
  const addCriterion = (name: string, c: PairwiseMatrixEntry['criterion_a']) => {
    if (!byName.has(name)) {
      byName.set(name, {
        criterionAId: binaryToUuid(c.id), criterionAName: name, criterionBId: '', criterionBName: '', value: 0,
        dataSource: c.data_source, formulaType: c.formula_type, preference: c.preference, label: c.label,
      });
    }
  };
  for (const e of entries) {
    addCriterion(e.sponsorship_criterion_name_a, e.criterion_a);
    addCriterion(e.sponsorship_criterion_name_b, e.criterion_b);
  }
  const criteriaOrder = Array.from(byName.values());
  const names = criteriaOrder.map((c) => c.criterionAName);
  const pairs: PairwiseInput[] = entries.map((e) => ({
    criteriaNameA: e.sponsorship_criterion_name_a,
    criteriaNameB: e.sponsorship_criterion_name_b,
    value: e.value,
  }));

  if (missingPairs(names, pairs).length > 0) {
    throw new Error(VALIDATION_MESSAGES.RANKING_INCOMPLETE);
  }
  const consistency = calculateConsistency(buildPairwiseMatrix(names, pairs), names);
  if (!consistency.isConsistent) {
    throw new Error(formatMessage(VALIDATION_MESSAGES.RANKING_INCONSISTENT, { cr: consistency.cr.toFixed(2) }));
  }

  const criteria: RankingCriterion[] = criteriaOrder.map((c, i) => ({
    id: c.criterionAId, name: c.criterionAName, label: c.label, preference: c.preference, weight: consistency.weights[i],
  }));
  const summary = {
    n: consistency.n, lambdaMax: consistency.lambdaMax, ci: consistency.ci, ri: consistency.ri, cr: consistency.cr,
  };

  const applicants: QualifiedApplicants[] = await getQualifiedApplicants(sponsorshipId, prisma);
  if (applicants.length === 0) {
    return { sponsorshipId, criteria, consistency: summary, results: [], excluded: [] };
  }
  const applicantsConverted: QualifiedApplicantsConverted[] = applicants.map((e) => toConvertedQualifiedApplicants(e));
  const appIdByStudent = new Map(applicantsConverted.map((a) => [a.studentId, a.appId]));

  const processedApplicants: Record<string, any>[] = await processApplicantsData(applicantsConverted, criteriaOrder);

  const rules = (await getSponsorshipRulesRepo([sponsorshipId], prisma)).get(sponsorshipId.toLowerCase());
  const ruleStudents = rules && hasRules(rules)
    ? await getRuleStudentsRepo(applicantsConverted.map((a) => a.studentId), prisma)
    : null;

  // Ineligible applicants stay out of the pool, because TOPSIS scores depend on who is in it.
  // A blank must not be scored as 0: for "lower is better" criteria that would be the best value.
  const excluded: ExcludedApplicant[] = [];
  const complete = processedApplicants.filter((applicant) => {
    const ruleStudent = ruleStudents?.get(applicant.id);
    const reasons: RuleFailure[] = [
      ...(ruleStudent ? evaluateRules(ruleStudent, rules) : []),
      ...criteriaOrder.filter((c) => applicant[c.criterionAName] === null).map((c) => missingData(c.label)),
    ];
    if (reasons.length === 0) return true;
    excluded.push({
      studentId: applicant.id,
      appId: appIdByStudent.get(applicant.id) ?? null,
      name: applicant.name,
      reasons,
    });
    return false;
  });

  const isBenefit = criteriaOrder.map((c) => c.preference === Preference.MAX);
  const ranked = topsis(complete, names, isBenefit, consistency.weights);

  return {
    sponsorshipId,
    criteria,
    consistency: summary,
    results: ranked.map((row) => ({ ...row, appId: appIdByStudent.get(row.id) ?? null })),
    excluded,
  };
};

/** Live ranking rows (kept as an array for the existing ranking screen). */
export const rankStudent = async (sponsorshipId: string): Promise<SawScoreType[]> => {
  return (await computeRanking(sponsorshipId)).results;
};

/**
 * Updates the sponsorship criterion along with required columns and pairwise data.
 *
 * This function handles both creation and update logic depending on whether the sponsorship
 * already has existing criteria. It performs all operations inside a Prisma transaction to 
 * maintain consistency.
 *
 * @param payload - The criterion data payload containing criteria, required columns, and pairwise comparisons.
 * @param sponsorshipId - The ID of the sponsorship this criterion belongs to.
 * @param authHeader - Authorization header for user context (unused in current implementation).
 * @returns CriterionResponse or null after updating/creating criteria.
 */
export const updateSponsorshipCriterion = async (
  payload: CriterionPayload,
  sponsorshipId: string,
  authHeader: string
): Promise<ToSponsorshipCriteriResponse | null> => {
  const categoryCriterionId: string = payload.criterionCategoryId;
  return await prisma.$transaction(async (prisma: PrismaClient) => {
    // get all sponsorhipCrierion data using sponsorshipId
    const sponsorshipCriterionData: sponsorshipCriterion[] =
      await getAllSponsorshipCriterionRepo(sponsorshipId, prisma);
    if (payload.criteria.length === 0) {
      return null;
    }

    // if the sponsorship still dont have criterion
    if (sponsorshipCriterionData.length == 0) {
      const sponsorshipCriterion: SponsorshipCriterion[] = [];
      for (const data of payload.criteria) {
        const sponsorshipCriterionData: sponsorshipCriterion =
          await handleCriterion(
            data,
            [],
            categoryCriterionId,
            sponsorshipId,
            [],
            "",
            "CREATE",
            prisma
          );
        
        // save required column
        if(data.dataSource !== 'CUSTOM_INPUT') { 
          if (data.requiredColumns.length > 0) {
            await bulkCreateRequiredColumn(
              data.requiredColumns,
              binaryToUuid(sponsorshipCriterionData.id),
              prisma
            );
          }
        }

        sponsorshipCriterion.push({
          id: binaryToUuid(sponsorshipCriterionData.id),
          name: sponsorshipCriterionData.name,
        });
      }

      // save the criterion pairwise
      if (payload.pairwise.length > 0) {
        await bulkCreatePairwiseCriterion(
          payload.pairwise,
          sponsorshipCriterion,
          sponsorshipId,
          prisma
        );
      }
    } else {
      const sponsorshipCrit: SponsorshipCriterion[] = [];
      // loop through the existing criterion data
      for (const data of payload.criteria) {
        const criteria = sponsorshipCriterionData.find(
          (c) => c.name === data.name
        );
        const convertedData: Prisma.sponsorshipCriterionUncheckedCreateInput = toSponsorshipCriterion(
          data,
          categoryCriterionId,
          sponsorshipId
        );

        // Create or update the sponsorship criterion
        const sponsorshipCriterion = criteria
          ? await updateSponsorshipCriterionRepo(
              convertedData,
              binaryToUuid(criteria.id),
              prisma
            )
          : await createSponsorshipCriterionRepo(convertedData, prisma);
        console.log("Created/Updated sponsorship criterion");

        // Sync required columns
        if(data.dataSource !== 'CUSTOM_INPUT') {
          const sponsorshipCriterionId = binaryToUuid(sponsorshipCriterion.id);
          await syncRequiredColumns(
            data.requiredColumns,
            sponsorshipCriterionId,
            prisma
          );
          console.log("Sync required columns");
        }

        sponsorshipCrit.push({
          id: binaryToUuid(sponsorshipCriterion.id),
          name: sponsorshipCriterion.name,
        });
      }

      console.log("loop done");
      // sync pairwise data
      await syncPairwiseCriterion(
        payload.pairwise,
        sponsorshipCrit,
        sponsorshipId,
        prisma
      );
      console.log("Sync pairwise done");

      await handleCriterion(
        null,
        payload.criteria,
        "",
        "",
        sponsorshipCriterionData,
        "",
        "DELETE",
        prisma
      );
      console.log("Delete criterion done");
    }

    // get the details and pass it on front end
    const criterionResponse: SponsorshipCriterionModel[] = await getSponsorshipCriterionRepo( sponsorshipId, prisma );
    const criterionPairwiseResponse: SponsorshipCriteriaPairwise[] = await getAllSponsorshipCriterionPairwiseRepo( sponsorshipId, prisma);

    const convertedResponse: ToSponsorshipCriteriResponse = toSponsorshipCriteriResponse(criterionResponse, criterionPairwiseResponse, sponsorshipId, categoryCriterionId);
    return convertedResponse;
  }, {
    timeout: 30000 // in milliseconds
  });
};

/**
 * Handles create, update, or delete operations for a sponsorship criterion.
 *
 * Depending on the `action` parameter, this function:
 * - Creates a new criterion ("CREATE")
 * - Updates an existing criterion ("UPDATE")
 * - Deletes criteria that are no longer present in the provided `criterionArray` ("DELETE")
 *
 * @param criterion - The criterion to be created or updated (required for CREATE/UPDATE).
 * @param criterionArray - The latest array of criteria from the user (used for DELETE comparison).
 * @param categoryCriterionId - ID of the category this criterion belongs to.
 * @param sponsorshipId - ID of the sponsorship campaign.
 * @param sponsorshipCriterionData - Existing criteria in the database (used for DELETE comparison).
 * @param id - UUID of the criterion to update (required for UPDATE).
 * @param action - The action to perform: "CREATE" | "UPDATE" | "DELETE".
 * @param prisma - Prisma client instance.
 * @returns The created/updated criterion, or null if deleting.
 */
const handleCriterion = async (
  criterion: Criteria,
  criterionArray: Criteria[] = [],
  categoryCriterionId: string = "",
  sponsorshipId: string = "",
  sponsorshipCriterionData: sponsorshipCriterion[] = [],
  id: string = "",
  action: Action = "CREATE",
  prisma: PrismaClient
): Promise<sponsorshipCriterion | null> => {
  let convertedData: Prisma.sponsorshipCriterionUncheckedCreateInput;
  const deleteIds: string[] = [];

  if (['CREATE', 'UPDATE',].includes(action)) {
    convertedData = toSponsorshipCriterion(
      criterion,
      categoryCriterionId,
      sponsorshipId
    );
  }

  if (action == "CREATE") {
    return await createSponsorshipCriterionRepo(convertedData, prisma);
  } else if (action == "UPDATE") {
    return await updateSponsorshipCriterionRepo(convertedData, id, prisma);
  }
  for (const data of sponsorshipCriterionData) {
    const criteria = criterionArray.find((c) => c.name === data.name);
    if (!criteria) {
      deleteIds.push(binaryToUuid(data.id));
    }
  }

  if (deleteIds.length > 0) {
    await deleteManySponsorshipCriterionRepo(deleteIds, prisma);
  }
  return null;
};

/**
 * Bulk creates required columns associated with a specific sponsorship criterion.
 *
 * This function transforms the input `requiredColumns` into database-compatible format
 * and saves them in bulk to optimize performance.
 *
 * @param requiredColumns - Array of required column definitions to associate with the criterion.
 * @param sponsorshipCriterionDataId - The UUID of the criterion to link these columns to.
 * @param prisma - Prisma client instance.
 * @returns A promise that resolves once the required columns have been saved.
 */
const bulkCreateRequiredColumn = async (
  requiredColumns: RequiredColumns[],
  sponsorshipCriterionDataId: string = "",
  prisma: PrismaClient
): Promise<void> => {
  const bulk: Prisma.criterionRequiredColumnUncheckedCreateInput[] = [];
  for (const col of requiredColumns) {
    const convertedRequiredColumnData: Prisma.criterionRequiredColumnUncheckedCreateInput =
      toRequiredColumn(col, sponsorshipCriterionDataId);
    bulk.push(convertedRequiredColumnData);
  }

  await createManyRequiredColumnRepo(bulk, prisma);
};

/**
 * Bulk creates pairwise comparisons for sponsorship criteria.
 *
 * This function maps over the given `pairwise` data, matches each pair with their corresponding
 * criterion IDs from `sponsorshipCriterion`, converts them into a database-compatible format,
 * and performs a bulk insert.
 *
 * @param pairwise - Array of pairwise comparison data between criteria.
 * @param sponsorshipCriterion - Array of created or existing sponsorship criteria, used to resolve IDs.
 * @param sponsorshipId - The ID of the sponsorship to associate the pairwise data with.
 * @param prisma - Prisma client instance.
 * @returns A promise that resolves after saving all valid pairwise comparisons.
 */
const bulkCreatePairwiseCriterion = async (
  pairwise: Pairwise[],
  sponsorshipCriterion: SponsorshipCriterion[],
  sponsorshipId: string,
  prisma: PrismaClient
): Promise<void> => {
  const bulk: Prisma.sponsorshipCriteriaPairwiseUncheckedCreateInput[] = [];

  for (const pair of pairwise) {
    const criterionA = sponsorshipCriterion.find(
      (c) => c.name === pair.criteriaNameA
    );
    const criterionB = sponsorshipCriterion.find(
      (c) => c.name === pair.criteriaNameB
    );

    if (!criterionA || !criterionB) {
      continue;
    }

    const pairwiseConverted: Prisma.sponsorshipCriteriaPairwiseUncheckedCreateInput =
      toCriteriaPairwise(
        criterionA.id,
        criterionB.id,
        sponsorshipId,
        pair
      );
    bulk.push(pairwiseConverted);
  }

  await saveBulkPairwiseCriteriaRepo(bulk, prisma);
};

/**
 * Synchronizes the required columns for a given sponsorship criterion.
 *
 * This function compares incoming required columns against those already in the database.
 * It will:
 * - Add new required columns that don't exist yet
 * - Update existing ones if needed
 * - Delete any columns that were removed from the input
 *
 * @param incomingCols - The latest required column definitions from the user input.
 * @param sponsorshipCriterionId - The UUID of the sponsorship criterion to sync columns for.
 * @param prisma - Prisma client instance.
 * @returns A promise that resolves once all create/update/delete operations are complete.
 */
const syncRequiredColumns = async (
  incomingCols: RequiredColumns[],
  sponsorshipCriterionId: string,
  prisma: PrismaClient
): Promise<void> => {
  const existingCols: criterionRequiredColumn[] =
    await getAllRequiredColumnRepo(sponsorshipCriterionId, prisma);
  const bulk: Prisma.criterionRequiredColumnUncheckedCreateInput[] = [];
  const deleteIds: string[] = [];

  for (const reqCol of incomingCols) {
    const match: criterionRequiredColumn = existingCols.find(
      (c) => c.table === reqCol.table && c.column === reqCol.column
    );
    const converted: Prisma.criterionRequiredColumnUncheckedCreateInput =
      toRequiredColumn(reqCol, sponsorshipCriterionId);

    if (!match) {
      bulk.push(converted);
    } else {
      await updateRequiredColumnRepo(converted, binaryToUuid(match.id), prisma);
    }
  }

  if (bulk.length > 0) {
    await createManyRequiredColumnRepo(bulk, prisma);
  }

  for (const existing of existingCols) {
    const stillExists: RequiredColumns = incomingCols.find(
      (c) => c.table === existing.table && c.column === existing.column
    );
    if (!stillExists) {
      deleteIds.push(binaryToUuid(existing.id));
    }
  }

  if (deleteIds.length > 0) {
    await deleteManyRequiredColumnRepo(deleteIds, prisma);
  }
};

/**
 * Synchronizes pairwise comparison data for sponsorship criteria.
 *
 * This function performs a full sync by:
 * - Inserting new pairwise entries that don't yet exist
 * - Updating existing entries if the value has changed
 * - Deleting any existing pairwise entries that are no longer present in the input
 *
 * @param incomingPairwise - Array of new or updated pairwise comparisons.
 * @param sponsorshipCriterionData - Current list of sponsorship criteria used to resolve IDs.
 * @param sponsorshipId - The sponsorship ID these pairwise relationships belong to.
 * @param prisma - Prisma client instance for database operations.
 */
const syncPairwiseCriterion = async (
  incomingPairwise: Pairwise[],
  sponsorshipCriterionData: SponsorshipCriterion[],
  sponsorshipId: string,
  prisma: PrismaClient
): Promise<void> => {
  const bulk: Prisma.sponsorshipCriteriaPairwiseUncheckedCreateInput[] = [];
  const deleteIds: string[] = [];
  const updatePromises: Promise<void>[] = [];

  // Fetch existing pairwise data
  const existingData: sponsorshipCriteriaPairwise[] =
    await getAllCriterionPairwiseRepo(sponsorshipId, prisma);

  // Create lookup maps
  const existingMap = new Map<string, sponsorshipCriteriaPairwise>();
  for (const d of existingData) {
    const key = `${d.sponsorship_criterion_name_a}-${d.sponsorship_criterion_name_b}`;
    existingMap.set(key, d);
  }

  const criterionMap = new Map<string, SponsorshipCriterion>();
  for (const c of sponsorshipCriterionData) {
    criterionMap.set(c.name, c);
  }

  // Process incoming pairwise comparisons
  for (const pairwise of incomingPairwise) {
    const criterionA = criterionMap.get(pairwise.criteriaNameA);
    const criterionB = criterionMap.get(pairwise.criteriaNameB);

    if (!criterionA || !criterionB) continue;

    const key = `${pairwise.criteriaNameA}-${pairwise.criteriaNameB}`;
    const existing = existingMap.get(key);
    const newEntry = toCriteriaPairwise(
      criterionA.id,
      criterionB.id,
      sponsorshipId,
      pairwise
    );

    if (!existing) {
      bulk.push(newEntry);
    } else {
      // Only update if value has changed
      if (existing.value !== pairwise.value) {
        updatePromises.push(
          updatePairwiseCriteriaRepo(
            newEntry,
            binaryToUuid(existing.id),
            prisma
          )
        );
      }
      existingMap.delete(key); // Mark as processed
    }
  }

  // Insert new entries
  if (bulk.length > 0) {
    await saveBulkPairwiseCriteriaRepo(bulk, prisma);
  }

  // Perform updates
  if (updatePromises.length > 0) {
    await Promise.all(updatePromises);
  }

  // Delete unmatched existing entries
  for (const [key, unreferenced] of existingMap.entries()) {
    deleteIds.push(binaryToUuid(unreferenced.id));
  }

  if (deleteIds.length > 0) {
    await deleteManySponsorshipPairwiseCriterion(deleteIds, prisma);
  }
};


const generateAppId = async (sponsorshipId: string, prisma: any): Promise<string> => {
  const year = new Date().getFullYear();
  const last = await getLastAppIdRepo(sponsorshipId, year, prisma);
  const next = last ? Number(last.split("-")[1]) + 1 : 1;
  return `${year}-${String(next).padStart(5, "0")}`;
};

type ColumnValue = { column: string; value: number | boolean | null };

const YES_NO_COLUMNS: string[] = [
  ColumnEnum.IS_SOLO_PARENT, ColumnEnum.IS_CHILD_OF_SOLO_PARENT, ColumnEnum.IS_INDIGENOUS_PEOPLE,
  ColumnEnum.IS_SPED, ColumnEnum.IS_PWD,
];
const INCOME_COLUMNS: string[] = [ColumnEnum.FATHER_INCOME, ColumnEnum.MOTHER_INCOME, ColumnEnum.GUARDIAN_INCOME];

/**
 * A criterion's value from its student columns, or null when a needed one is blank. Two blanks
 * are fine: an unanswered yes/no means No, and a missing income counts as 0 as long as another
 * income is filled in (e.g. no guardian).
 */
const criterionValue = (values: ColumnValue[], dataSource: DataSource, formulaType: FormulaType | null): number | null => {
  if (values.length === 0) return 0;

  const hasIncome = values.some((v) => INCOME_COLUMNS.includes(v.column) && v.value !== null);
  const numbers = values.map(({ column, value }) => {
    if (value !== null) return Number(value);
    if (YES_NO_COLUMNS.includes(column)) return 0;
    return hasIncome && INCOME_COLUMNS.includes(column) ? 0 : null;
  });

  // A plain column criterion uses a single column (the last one, if several were saved).
  if (dataSource === DataSource.COLUMN) return numbers[numbers.length - 1];
  if (numbers.includes(null)) return null;

  const total = numbers.reduce((sum, n) => sum + n, 0);
  return formulaType === FormulaType.AVG ? total / numbers.length : total;
};

/** Interview and exam results as a score. Pending is null: there is no result to rank by yet. */
const EVALUATION_SCORE: Record<EvaluationStatus, number | null> = { PASSED: 1, FAILED: 0, PENDING: null };

/** Each applicant's value per criterion. The number of queries depends on the criteria, not on the applicants. */
const processApplicantsData = async (
  applicants: QualifiedApplicantsConverted[],
  criteriaOrder: CriteriaPairwiseConverted[],
): Promise<Record<string, any>[]> => {
  const studentIds = applicants.map((a) => a.studentId);
  const isColumnBased = (c: CriteriaPairwiseConverted) => c.dataSource === DataSource.COLUMN || c.dataSource === DataSource.COMPUTED;

  const requiredColumns = new Map<string, criterionRequiredColumn[]>();
  const customValues = new Map<string, Map<string, number>>();
  for (const criterion of criteriaOrder) {
    if (isColumnBased(criterion)) requiredColumns.set(criterion.criterionAId, await getRequiredColumn(criterion.criterionAId, prisma));
    else customValues.set(criterion.criterionAId, await getCustomInputValuesRepo(criterion.criterionAId, studentIds, prisma));
  }
  const studentColumns = [...requiredColumns.values()].flat().filter((c) => c.table === TableEnum.STUDENT).map((c) => c.column);
  const students = await getStudentColumnsRepo(studentIds, studentColumns, prisma);

  return applicants.map((applicant) => {
    const evaluations: Record<string, number | null> = {
      [ColumnEnum.INTERVIEW_STATUS]: EVALUATION_SCORE[applicant.interviewStatus] ?? null,
      [ColumnEnum.EXAM_STATUS]: EVALUATION_SCORE[applicant.examStatus] ?? null,
    };
    const { first_name, middle_name, last_name } = applicant.student;
    const row: Record<string, any> = { id: applicant.studentId, name: [first_name, middle_name, last_name].filter(Boolean).join(" ") };

    for (const criterion of criteriaOrder) {
      row[criterion.criterionAName] = isColumnBased(criterion)
        ? criterionValue(
            requiredColumns.get(criterion.criterionAId).map(({ table, column }) => ({
              column,
              value: table === TableEnum.SPONSORSHIP_APPLICATION ? evaluations[column] : students.get(applicant.studentId)?.[column] ?? null,
            })),
            criterion.dataSource,
            criterion.formulaType,
          )
        : customValues.get(criterion.criterionAId).get(applicant.studentId) ?? null;
    }
    return row;
  });
}

function normalizeSAW(data: Record<string, any>[], criteria: string[], isBenefit: boolean[]): number[][] {
    return criteria.map((criterion, index) => {
        const values: number[] = data.map(applicant => {
            if (typeof applicant[criterion] !== 'number') {
                throw new Error(`Invalid value for criterion ${criterion} in applicant ${applicant.id}`);
            }
            return applicant[criterion];
        });
        const max: number = Math.max(...values);
        const min: number = Math.min(...values);

        if (max === min) {
            return data.map(() => 1);
        }
        
        return data.map(applicant => isBenefit[index] ? applicant[criterion] / max : min / applicant[criterion]);
    });
}

function calculateSAWScores(normalizedMatrix: number[][], weights: number[], applicants: Record<string, any>[], criteriaNames: string[]): SawScoreType[] {
  return applicants.map((applicant, i) => {
      const score: number = criteriaNames.reduce((sum, _, j) => sum + (normalizedMatrix[j][i] * weights[j]), 0);
      return { id: applicant.id, name: applicant.name, score, evaluation: [] };
  });
}

/** Coordinators see the applicants of their own sponsorships; admins see all. */
export const getAllApplicantsByStage = async (
  params: QueryParams,
  authHeader: string
): Promise<ConvertedGetAllApplicantsByStageResult> => {

  const { userId } = extractUserFromToken(authHeader);
  const isAdmin = (await getUserRole(userId)) === "system admin";
  const data: GetAllApplicantsByStageResult = await getAllApplicantsByStageRepo(
    params, prisma, isAdmin ? undefined : userId
  );

  const converted: applicants[] = data.data.map( e => toConvertedApplicants(e));

  const response: ConvertedGetAllApplicantsByStageResult = {
    applicants: converted,
    totalCount: data.totalCount
  }

  return response;
};
/** True when the sponsorship is OPEN and still has application slots (see findOpenSponsorshipIdsRepo). */
export const isSponsorshipOpen = async (sponsorshipId: string): Promise<boolean> => {
  const ids = await findOpenSponsorshipIdsRepo(prisma, { id: uuidToBinary(sponsorshipId) });
  return ids.length > 0;
};

/** Uuids of the sponsorships matching `where` that are accepting applications right now. */
const openIdSet = async (where: any = {}): Promise<Set<string>> =>
  new Set((await findOpenSponsorshipIdsRepo(prisma, where)).map(binaryToUuid));

/**
 * Setup Manager "Active" toggle. Leaves `status` alone, so turning a sponsorship back on restores
 * whether its applications were open or closed.
 */
export const updateSponsorshipActive = async (
  sponsorshipId: string,
  isActive: boolean,
  authHeader: string
): Promise<{ sponsorshipId: string; isActive: boolean }> => {
  const { userId } = extractUserFromToken(authHeader);
  const result = await updateSponsorshipActiveRepo(sponsorshipId, isActive, userId, prisma);
  return { sponsorshipId: binaryToUuid(result.id), isActive: result.is_active };
};

export const updateSponsorshipStatus = async (
  sponsorshipId: string,
  status: sponsorship_status,
  authHeader: string
): Promise<{ sponsorshipId: string; status: sponsorship_status }> => {
  const { userId } = extractUserFromToken(authHeader);
  const result = await updateSponsorshipStatusRepo(sponsorshipId, status, userId, prisma);
  return { sponsorshipId: binaryToUuid(result.id), status: result.status };
};

export type RankingSnapshot = {
  id: string;
  sponsorshipId: string;
  finalizedAt: string;
  finalizedBy: string;
  criteria: RankingCriterion[];
  consistency: { cr: number; lambdaMax: number };
  results: {
    rank: number; studentId: string; appId: string | null; name: string;
    score: number; sPlus: number; sMinus: number;
    breakdown: Record<string, { raw: number; normalized: number; weighted: number }>;
  }[];
  excluded: ExcludedApplicant[];
};

const toRankingSnapshot = (r: any): RankingSnapshot => ({
  id: binaryToUuid(r.id),
  sponsorshipId: binaryToUuid(r.sponsorship_id),
  finalizedAt: new Date(r.finalized_at).toISOString(),
  finalizedBy: binaryToUuid(r.finalized_by),
  criteria: r.criteria,
  consistency: { cr: r.consistency_ratio, lambdaMax: r.lambda_max },
  results: (r.entries ?? []).map((e: any) => ({
    rank: e.rank,
    studentId: binaryToUuid(e.student_id),
    appId: e.app_id ?? null,
    name: e.student_name,
    score: e.score,
    sPlus: e.s_plus,
    sMinus: e.s_minus,
    breakdown: e.breakdown,
  })),
  excluded: (r.exclusions ?? []).map((e: any) => ({
    studentId: binaryToUuid(e.student_id), appId: e.app_id ?? null, name: e.student_name, reasons: e.reasons,
  })),
});

/** Live ranking with weights, consistency and the full per-criterion breakdown (not saved). */
export const previewRanking = async (sponsorshipId: string): Promise<RankingComputation> => computeRanking(sponsorshipId);

/**
 * Freezes the current ranking: recomputes it and stores weights, consistency and every row.
 * Replaces the previous active snapshot (which is kept as history).
 */
export const finalizeRanking = async (
  sponsorshipId: string,
  authHeader: string
): Promise<RankingSnapshot> => {
  const { userId } = extractUserFromToken(authHeader);
  await assertNotInMatchingRun(sponsorshipId, prisma);
  const ranking = await computeRanking(sponsorshipId);
  if (ranking.results.length === 0) {
    throw new Error(
      ranking.excluded.length > 0 ? VALIDATION_MESSAGES.RANKING_ALL_EXCLUDED : VALIDATION_MESSAGES.RANKING_NO_APPLICANTS
    );
  }

  const saved = await prisma.$transaction(async (tx) => createRankingResultRepo(tx, {
    sponsorshipId,
    criteria: ranking.criteria,
    consistencyRatio: ranking.consistency.cr,
    lambdaMax: ranking.consistency.lambdaMax,
    finalizedBy: userId,
    entries: ranking.results.map((r) => ({
      studentId: r.id, appId: r.appId, studentName: r.name, rank: r.rank,
      score: r.score, sPlus: r.sPlus, sMinus: r.sMinus, breakdown: r.breakdown,
    })),
    excluded: ranking.excluded,
  }));
  return toRankingSnapshot(saved);
};

/** The active finalized ranking, or null if none has been finalized. */
export const getFinalizedRanking = async (sponsorshipId: string): Promise<RankingSnapshot | null> => {
  const result = await getActiveRankingResultRepo(sponsorshipId, prisma);
  return result ? toRankingSnapshot(result) : null;
};
