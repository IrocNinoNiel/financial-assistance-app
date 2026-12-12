import { APPLICATION_STATUS, VALIDATION_MESSAGES } from "../utils";

/**
 * Why a student cannot apply to a sponsorship. The grants list shows ineligible sponsorships
 * disabled with these reasons, and the apply endpoint refuses with the same ones, so both
 * always agree.
 */
export enum IneligibleReason {
  NOT_OPEN = "NOT_OPEN",
  SCHOOL_NOT_SET = "SCHOOL_NOT_SET",
  SCHOOL_MISMATCH = "SCHOOL_MISMATCH",
  SCHOLARSHIP_DECLARATION_MISSING = "SCHOLARSHIP_DECLARATION_MISSING",
  HAS_EXISTING_SCHOLARSHIP = "HAS_EXISTING_SCHOLARSHIP",
  ALREADY_APPLIED = "ALREADY_APPLIED",
}

export const INELIGIBLE_REASON_MESSAGES: Record<IneligibleReason, string> = {
  [IneligibleReason.NOT_OPEN]: VALIDATION_MESSAGES.SPONSORSHIP_NOT_OPEN,
  [IneligibleReason.SCHOOL_NOT_SET]: VALIDATION_MESSAGES.ELIGIBILITY_SCHOOL_NOT_SET,
  [IneligibleReason.SCHOOL_MISMATCH]: VALIDATION_MESSAGES.ELIGIBILITY_SCHOOL_MISMATCH,
  [IneligibleReason.SCHOLARSHIP_DECLARATION_MISSING]: VALIDATION_MESSAGES.ELIGIBILITY_DECLARATION_MISSING,
  [IneligibleReason.HAS_EXISTING_SCHOLARSHIP]: VALIDATION_MESSAGES.ELIGIBILITY_HAS_EXISTING_SCHOLARSHIP,
  [IneligibleReason.ALREADY_APPLIED]: VALIDATION_MESSAGES.STUDENT_ALREADY_APPLIED,
};

export type EligibilityStudent = {
  collegeSchoolId: string | null;
  /** null = the student has not answered the outside-scholarship question yet. */
  hasExternalScholarship: boolean | null;
  /** The student's active applications, by sponsorship id. */
  applications: { sponsorshipId: string; status: string }[];
};

export type EligibilitySponsorship = {
  id: string;
  isOpen: boolean;
  /** Empty = open to all schools. */
  schoolIds: string[];
  allowExistingScholarship: boolean;
};

export type Eligibility = {
  eligible: boolean;
  ineligibleReasons: { code: IneligibleReason; message: string }[];
};

/** A student "has a scholarship" if AWARDED in another FINAS sponsorship or they declared one. */
export const hasExistingScholarship = (student: EligibilityStudent, exceptSponsorshipId: string): boolean =>
  student.hasExternalScholarship === true ||
  student.applications.some(
    (a) => a.status === APPLICATION_STATUS.AWARDED && a.sponsorshipId !== exceptSponsorshipId,
  );

export const evaluateEligibility = (
  student: EligibilityStudent,
  sponsorship: EligibilitySponsorship,
): Eligibility => {
  const reasons: IneligibleReason[] = [];

  if (!sponsorship.isOpen) reasons.push(IneligibleReason.NOT_OPEN);

  if (sponsorship.schoolIds.length > 0) {
    if (!student.collegeSchoolId) reasons.push(IneligibleReason.SCHOOL_NOT_SET);
    else if (!sponsorship.schoolIds.includes(student.collegeSchoolId)) reasons.push(IneligibleReason.SCHOOL_MISMATCH);
  }

  if (student.hasExternalScholarship === null) {
    reasons.push(IneligibleReason.SCHOLARSHIP_DECLARATION_MISSING);
  }

  if (!sponsorship.allowExistingScholarship && hasExistingScholarship(student, sponsorship.id)) {
    reasons.push(IneligibleReason.HAS_EXISTING_SCHOLARSHIP);
  }

  if (student.applications.some((a) => a.sponsorshipId === sponsorship.id)) {
    reasons.push(IneligibleReason.ALREADY_APPLIED);
  }

  return {
    eligible: reasons.length === 0,
    ineligibleReasons: reasons.map((code) => ({ code, message: INELIGIBLE_REASON_MESSAGES[code] })),
  };
};
