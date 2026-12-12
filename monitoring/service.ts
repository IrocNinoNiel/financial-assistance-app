import { PrismaClient } from "@prisma/client";
import {
  APPLICATION_STATUS,
  GRANTEE_STATUSES,
  QueryParams,
  VALIDATION_MESSAGES,
  binaryToUuid,
  extractUserFromToken,
  manilaToday,
  parseManilaDate,
  toManilaDateString,
  uuidToBinary,
} from "../utils";
import { getUserRole } from "../authentication/service";
import {
  findGranteeAppRepo,
  getGranteesRepo,
  updateGranteeStatusRepo,
} from "./repository";

// A grantee can only be moved from ACTIVE into one of these terminal states via
// the monitoring list. Reinstatement (back to ACTIVE) is out of scope.
const ALLOWED_TRANSITIONS: string[] = [
  APPLICATION_STATUS.DELISTED,
  APPLICATION_STATUS.GRADUATED,
];

const prisma = new PrismaClient();

// The Monitoring List "Type" filter maps to a stored grantee lifecycle status.
// "Active" grantees are stored as AWARDED (Awarded == Active).
const TYPE_TO_STATUS: Record<string, APPLICATION_STATUS> = {
  active: APPLICATION_STATUS.AWARDED,
  delisted: APPLICATION_STATUS.DELISTED,
  graduated: APPLICATION_STATUS.GRADUATED,
};

// AWARDED is stored in the DB but presented as "ACTIVE" in the monitoring list
// so the Status column reads Active / Delisted / Graduated per spec.
const STATUS_LABEL: Record<string, string> = {
  [APPLICATION_STATUS.AWARDED]: "ACTIVE",
  [APPLICATION_STATUS.DELISTED]: "DELISTED",
  [APPLICATION_STATUS.GRADUATED]: "GRADUATED",
};

const completeName = (s: any): string => {
  const given = [s.first_name, s.middle_name].filter(Boolean).join(" ");
  const ext = s.extension_name ? ` ${s.extension_name}` : "";
  return `${s.last_name}, ${given}${ext}`.trim();
};

// Academic year is stored as start/end ints on the related academicYear and
// presented as a "2024-2025" label. Null when either bound is missing.
const academicYearLabel = (ay: any): string | null => {
  if (!ay || ay.academic_year_start == null || ay.academic_year_end == null) {
    return null;
  }
  return `${ay.academic_year_start}-${ay.academic_year_end}`;
};

const toGranteeRow = (row: any, seq: number) => ({
  seq,
  awardNumber: row.award_number ?? null,
  grantName: row.sponsorship?.name ?? null,
  batch: row.sponsorship?.batch_number ?? null,
  academicYear: academicYearLabel(row.sponsorship?.academicYear),
  semester: row.sponsorship?.academicYear?.school_term ?? null,
  studentId: row.student?.id ? binaryToUuid(row.student.id) : null,
  completeName: completeName(row.student),
  gender: row.student?.sex ?? null,
  yearLevel: row.student?.college_year_level ?? null,
  course: row.student?.college_program_name ?? null,
  school: row.student?.college_school?.school_name ?? null,
  shsGwa: row.student?.shs_gwa ?? null,
  collegeGwa: row.student?.college_gwa ?? null,
  /** @deprecated same as collegeGwa */
  gwa: row.student?.college_gwa ?? null,
  status: STATUS_LABEL[row.application_status] ?? row.application_status,
  statusDate: toManilaDateString(row.status_changed_at),
  statusRemarks: row.status_remarks ?? null,
});

export const getGrantees = async (
  authHeader: string,
  params: QueryParams,
  type: string,
) => {
  // Base set: everyone who has ever been a grantee (ACTIVE/DELISTED/GRADUATED).
  // A specific Type narrows to a single lifecycle status.
  const status = TYPE_TO_STATUS[type?.toLowerCase()];
  const where: any = {
    record_status: true,
    application_status: status ? status : { in: GRANTEE_STATUSES },
  };

  // Scholarship name + academic year are attributes of the related sponsorship.
  const sponsorship: any = {};
  if (params.search) {
    sponsorship.name = { contains: params.search };
  }
  if (params.academic_year_id) {
    sponsorship.academic_year_id = uuidToBinary(params.academic_year_id);
  }

  // A sponsor only ever sees grantees under sponsorships they own. Admins and
  // coordinators are unscoped.
  const { userId } = extractUserFromToken(authHeader);
  const role = await getUserRole(userId);
  if (role === "sponsor") {
    sponsorship.sponsor_id = uuidToBinary(userId);
  }

  if (Object.keys(sponsorship).length) {
    where.sponsorship = sponsorship;
  }

  const { data, totalCount } = await getGranteesRepo(
    prisma,
    where,
    params.offset,
    params.limit,
  );

  const grantees = data.map((row: any, i: number) =>
    toGranteeRow(row, params.offset + i + 1),
  );

  return { grantees, totalCount };
};

export const changeGranteeStatus = async (
  applicationId: string,
  payload: { status?: string; remarks?: string; graduationDate?: string },
  authHeader: string,
) => {
  const target = payload.status?.toUpperCase();

  if (!target || !ALLOWED_TRANSITIONS.includes(target)) {
    throw new Error(VALIDATION_MESSAGES.INVALID_GRANTEE_STATUS);
  }
  if (target === APPLICATION_STATUS.DELISTED && !payload.remarks) {
    throw new Error(VALIDATION_MESSAGES.DELIST_REMARKS_REQUIRED);
  }

  // An explicit graduation date is only meaningful for GRADUATED, must be a real
  // calendar date, and cannot be in the future (Manila time).
  let effectiveDate: Date | null = null;
  const hasGraduationDate =
    payload.graduationDate !== undefined && payload.graduationDate !== null && payload.graduationDate !== "";
  if (hasGraduationDate) {
    if (target !== APPLICATION_STATUS.GRADUATED) {
      throw new Error(VALIDATION_MESSAGES.GRADUATION_DATE_ONLY_FOR_GRADUATED);
    }
    effectiveDate = parseManilaDate(payload.graduationDate);
    if (!effectiveDate) {
      throw new Error(VALIDATION_MESSAGES.GRADUATION_DATE_INVALID);
    }
    if (payload.graduationDate > manilaToday()) {
      throw new Error(VALIDATION_MESSAGES.GRADUATION_DATE_IN_FUTURE);
    }
  }

  const app: any = await findGranteeAppRepo(prisma, applicationId);
  if (!app) {
    throw new Error(VALIDATION_MESSAGES.GRANTEE_NOT_FOUND);
  }
  if (app.application_status !== APPLICATION_STATUS.AWARDED) {
    throw new Error(VALIDATION_MESSAGES.GRANTEE_NOT_ACTIVE);
  }

  const sponsorshipStart = toManilaDateString(app.sponsorship?.duration_from);
  if (hasGraduationDate && sponsorshipStart && payload.graduationDate < sponsorshipStart) {
    throw new Error(VALIDATION_MESSAGES.GRADUATION_DATE_BEFORE_SPONSORSHIP);
  }

  const statusChangedAt = effectiveDate ?? new Date();
  const statusRemarks = payload.remarks ? String(payload.remarks) : null;

  const { userId } = extractUserFromToken(authHeader);
  await updateGranteeStatusRepo(prisma, applicationId, target, statusChangedAt, statusRemarks, userId);

  return {
    applicationId,
    status: target,
    remarks: statusRemarks,
    statusDate: toManilaDateString(statusChangedAt),
    statusRemarks,
  };
};
