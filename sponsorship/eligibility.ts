import { APPLICATION_STATUS, formatMessage, VALIDATION_MESSAGES } from "../utils";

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

// ---------------------------------------------------------------------------
// Rules checked before ranking (applying is not blocked by them)
// ---------------------------------------------------------------------------

export enum RuleCode {
  INCOME_TOO_HIGH = "INCOME_TOO_HIGH",
  GRADE_TOO_LOW = "GRADE_TOO_LOW",
  RESIDENCY_MISMATCH = "RESIDENCY_MISMATCH",
  DOCUMENT_MISSING = "DOCUMENT_MISSING",
  DATA_MISSING = "DATA_MISSING",
  HAS_EXISTING_SCHOLARSHIP = "HAS_EXISTING_SCHOLARSHIP",
}

export type RuleFailure = { code: RuleCode; message: string; actual?: number | string; required?: number | string };

/** null or an empty list = the sponsorship does not have that rule. */
export type SponsorshipRules = {
  maxFamilyIncome: number | null;
  minShsGwa: number | null;
  maxCollegeGwa: number | null;
  citymuns: { id: number; name: string }[];
  requiredFiles: { id: string; name: string }[];
};

export type RuleStudent = {
  familyIncome: number | null;
  shsGwa: number | null;
  collegeGwa: number | null;
  permanentCitymunId: number | null;
  fileTypeIds: string[];
};

export const hasRules = (r: SponsorshipRules): boolean =>
  r.maxFamilyIncome !== null || r.minShsGwa !== null || r.maxCollegeGwa !== null ||
  r.citymuns.length > 0 || r.requiredFiles.length > 0;

/** A value that is needed but blank. */
export const missingData = (field: string): RuleFailure => ({
  code: RuleCode.DATA_MISSING, message: formatMessage(VALIDATION_MESSAGES.RULE_DATA_MISSING, { field }),
});

/** Every rule the student fails; empty = eligible. Limits are inclusive. */
export const evaluateRules = (student: RuleStudent, rules: SponsorshipRules): RuleFailure[] => {
  const failures: RuleFailure[] = [];
  const fail = (code: RuleCode, template: string, actual: number | string, required: number | string) =>
    failures.push({ code, message: formatMessage(template, { actual, required }), actual, required });

  if (rules.maxFamilyIncome !== null) {
    if (student.familyIncome === null) failures.push(missingData("family income"));
    else if (student.familyIncome > rules.maxFamilyIncome) {
      fail(RuleCode.INCOME_TOO_HIGH, VALIDATION_MESSAGES.RULE_INCOME_TOO_HIGH, student.familyIncome, rules.maxFamilyIncome);
    }
  }

  // An incoming student has only an SHS grade, so with both rules set one blank grade is fine.
  const shsRule = rules.minShsGwa !== null;
  const collegeRule = rules.maxCollegeGwa !== null;
  if (shsRule && student.shsGwa !== null && student.shsGwa < rules.minShsGwa) {
    fail(RuleCode.GRADE_TOO_LOW, VALIDATION_MESSAGES.RULE_SHS_GWA_TOO_LOW, student.shsGwa, rules.minShsGwa);
  }
  if (collegeRule && student.collegeGwa !== null && student.collegeGwa > rules.maxCollegeGwa) {
    fail(RuleCode.GRADE_TOO_LOW, VALIDATION_MESSAGES.RULE_COLLEGE_GWA_TOO_LOW, student.collegeGwa, rules.maxCollegeGwa);
  }
  const hasCheckedGrade = (shsRule && student.shsGwa !== null) || (collegeRule && student.collegeGwa !== null);
  if ((shsRule || collegeRule) && !hasCheckedGrade) {
    failures.push(missingData(shsRule && collegeRule ? "GWA" : shsRule ? "SHS GWA" : "college GWA"));
  }

  if (rules.citymuns.length > 0) {
    if (student.permanentCitymunId === null) failures.push(missingData("permanent city or municipality"));
    else if (!rules.citymuns.some((c) => c.id === student.permanentCitymunId)) {
      const required = rules.citymuns.map((c) => c.name).join(", ");
      failures.push({ code: RuleCode.RESIDENCY_MISMATCH, message: formatMessage(VALIDATION_MESSAGES.RULE_RESIDENCY_MISMATCH, { required }), required });
    }
  }

  for (const file of rules.requiredFiles) {
    if (!student.fileTypeIds.includes(file.id)) {
      failures.push({ code: RuleCode.DOCUMENT_MISSING, message: formatMessage(VALIDATION_MESSAGES.RULE_DOCUMENT_MISSING, { required: file.name }), required: file.name });
    }
  }

  return failures;
};
