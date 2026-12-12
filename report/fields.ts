import { manilaToday, toManilaDateString } from "../utils";

// Shared formatting used by the fixed reports and the ad hoc field catalogue.
// A "grantee row" is a sponsorshipApplication with its student (plus address
// and school relations) and sponsorship (plus academic year) included.

export type ColumnType = "text" | "number" | "money" | "date";

export interface ReportColumn {
  key: string;
  label: string;
  type?: ColumnType;
  // Relative width used to split the PDF page width between columns.
  weight?: number;
}

export interface ReportField extends ReportColumn {
  group: string;
  // Whether a sponsor may select this field (Data Privacy Act: personal,
  // financial and sensitive-category data stays with admins/coordinators).
  sponsorVisible: boolean;
  get: (row: any) => string | number | null;
}

export const SEMESTER_LABEL: Record<number, string> = {
  1: "1st Semester",
  2: "2nd Semester",
  3: "Summer",
};

export const GRANTEE_STATUS_LABEL: Record<string, string> = {
  AWARDED: "Active",
  DELISTED: "Delisted",
  GRADUATED: "Graduated",
};

export const semesterLabel = (term: number | null | undefined): string | null =>
  term == null ? null : SEMESTER_LABEL[term] ?? `Term ${term}`;

export const academicYearLabel = (ay: any): string | null =>
  ay && ay.academic_year_start != null && ay.academic_year_end != null
    ? `${ay.academic_year_start}-${ay.academic_year_end}`
    : null;

export const granteeName = (s: any): string => {
  if (!s) return "";
  const given = [s.first_name, s.middle_name].filter(Boolean).join(" ");
  const ext = s.extension_name ? ` ${s.extension_name}` : "";
  return `${s.last_name ?? ""}, ${given}${ext}`.trim();
};

const personName = (...parts: (string | null | undefined)[]): string | null => {
  const name = parts.filter(Boolean).join(" ").trim();
  return name || null;
};

const yesNo = (value: boolean | null | undefined): string | null =>
  value == null ? null : value ? "Yes" : "No";

const num = (value: any): number | null =>
  value == null || value === "" || isNaN(Number(value)) ? null : Number(value);

// Whole years between birthdate and today, both as Manila calendar dates.
export const ageOn = (birthdate: any, today: string = manilaToday()): number | null => {
  const born = toManilaDateString(birthdate);
  if (!born) return null;
  const [by, bm, bd] = born.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age;
};

const combinedIncome = (s: any): number | null => {
  const incomes = [s?.father_income, s?.mother_income, s?.guardian_income]
    .map(num)
    .filter((v): v is number => v !== null);
  return incomes.length ? incomes.reduce((a, b) => a + b, 0) : null;
};

// Always-first columns of every grantee-based report.
export const NAME_COLUMN: ReportColumn = { key: "name", label: "Name of Grantee", weight: 2.2 };

export const granteeNameValue = (row: any) => granteeName(row.student);

// Grant columns that lead every ad hoc report, right after Name.
export const GRANT_COLUMNS: (ReportColumn & { get: (row: any) => string | number | null })[] = [
  { key: "sponsorship", label: "Sponsor", weight: 1.8, get: (r) => r.sponsorship?.name ?? null },
  { key: "batch", label: "Batch No.", type: "number", weight: 0.7, get: (r) => r.sponsorship?.batch_number ?? null },
  { key: "academicYear", label: "Academic Year", weight: 1, get: (r) => academicYearLabel(r.sponsorship?.academicYear) },
  { key: "semester", label: "Semester", weight: 1, get: (r) => semesterLabel(r.sponsorship?.academicYear?.school_term) },
  { key: "awardNumber", label: "Award No.", weight: 1.2, get: (r) => r.award_number ?? null },
  { key: "status", label: "Status", weight: 0.9, get: (r) => GRANTEE_STATUS_LABEL[r.application_status] ?? r.application_status },
];

const s = (row: any) => row.student ?? {};

const addressFields = (prefix: "permanent" | "current", group: string): ReportField[] => [
  { key: `${prefix}Street`, label: "Street", group, sponsorVisible: false, weight: 1.6, get: (r) => s(r)[`${prefix}_street`] ?? null },
  { key: `${prefix}Barangay`, label: "Barangay", group, sponsorVisible: false, weight: 1.2, get: (r) => s(r)[`${prefix}_barangay`]?.brgy_desc ?? null },
  { key: `${prefix}CityMun`, label: "City/Municipality", group, sponsorVisible: false, weight: 1.2, get: (r) => s(r)[`${prefix}_citynum`]?.citymun_desc ?? null },
  { key: `${prefix}Province`, label: "Province", group, sponsorVisible: false, weight: 1.2, get: (r) => s(r)[`${prefix}_province`]?.prov_desc ?? null },
  { key: `${prefix}Region`, label: "Region", group, sponsorVisible: false, weight: 1.2, get: (r) => s(r)[`${prefix}_region`]?.reg_desc ?? null },
  { key: `${prefix}ZipCode`, label: "Zip Code", group, sponsorVisible: false, weight: 0.7, get: (r) => s(r)[`${prefix}_zip_code`] ?? null },
];

const parentFields = (
  prefix: "father" | "mother" | "guardian",
  group: string,
  nameParts: (st: any) => (string | null | undefined)[],
): ReportField[] => [
  { key: `${prefix}Name`, label: "Name", group, sponsorVisible: false, weight: 1.8, get: (r) => personName(...nameParts(s(r))) },
  { key: `${prefix}Occupation`, label: "Occupation", group, sponsorVisible: false, weight: 1.2, get: (r) => s(r)[`${prefix}_occupation`] ?? null },
  { key: `${prefix}Income`, label: "Income", group, sponsorVisible: false, type: "money", weight: 1, get: (r) => num(s(r)[`${prefix}_income`]) },
  { key: `${prefix}Mobile`, label: "Mobile", group, sponsorVisible: false, weight: 1, get: (r) => s(r)[`${prefix}_mobile_number`] ?? null },
];

// The ad hoc field catalogue, in display order. Requests may only reference
// these keys; nothing from the request is ever used as a column name.
export const ADHOC_FIELDS: ReportField[] = [
  // Personal
  { key: "lastName", label: "Last Name", group: "Personal", sponsorVisible: true, weight: 1.2, get: (r) => s(r).last_name ?? null },
  { key: "firstName", label: "First Name", group: "Personal", sponsorVisible: true, weight: 1.2, get: (r) => s(r).first_name ?? null },
  { key: "middleName", label: "Middle Name", group: "Personal", sponsorVisible: true, weight: 1.2, get: (r) => s(r).middle_name ?? null },
  { key: "extensionName", label: "Extension", group: "Personal", sponsorVisible: true, weight: 0.6, get: (r) => s(r).extension_name ?? null },
  { key: "sex", label: "Sex", group: "Personal", sponsorVisible: true, weight: 0.6, get: (r) => s(r).sex ?? null },
  { key: "birthdate", label: "Birthdate", group: "Personal", sponsorVisible: false, type: "date", weight: 0.9, get: (r) => toManilaDateString(s(r).birthdate) },
  { key: "age", label: "Age", group: "Personal", sponsorVisible: false, type: "number", weight: 0.5, get: (r) => ageOn(s(r).birthdate) },
  { key: "placeOfBirth", label: "Place of Birth", group: "Personal", sponsorVisible: false, weight: 1.4, get: (r) => s(r).place_of_birth ?? null },
  { key: "height", label: "Height", group: "Personal", sponsorVisible: false, type: "number", weight: 0.6, get: (r) => num(s(r).height) },
  { key: "weight", label: "Weight", group: "Personal", sponsorVisible: false, type: "number", weight: 0.6, get: (r) => num(s(r).weight) },
  { key: "email", label: "Email", group: "Personal", sponsorVisible: false, weight: 1.8, get: (r) => s(r).email ?? null },
  { key: "mobileNumber", label: "Mobile", group: "Personal", sponsorVisible: false, weight: 1, get: (r) => s(r).mobile_number ?? null },

  // Special categories
  { key: "isSoloParent", label: "Solo Parent", group: "Special Categories", sponsorVisible: false, weight: 0.7, get: (r) => yesNo(s(r).is_solo_parent) },
  { key: "isChildOfSoloParent", label: "Child of Solo Parent", group: "Special Categories", sponsorVisible: false, weight: 0.8, get: (r) => yesNo(s(r).is_child_of_solo_parent) },
  { key: "isIndigenousPeople", label: "Indigenous People", group: "Special Categories", sponsorVisible: false, weight: 0.8, get: (r) => yesNo(s(r).is_indigenous_people) },
  { key: "indigenousGroup", label: "Indigenous Group", group: "Special Categories", sponsorVisible: false, weight: 1.2, get: (r) => s(r).indigenous_group ?? null },
  { key: "isSped", label: "SPED", group: "Special Categories", sponsorVisible: false, weight: 0.6, get: (r) => yesNo(s(r).is_sped) },
  { key: "isPwd", label: "PWD", group: "Special Categories", sponsorVisible: false, weight: 0.6, get: (r) => yesNo(s(r).is_pwd) },

  ...addressFields("permanent", "Permanent Address"),
  ...addressFields("current", "Current Address"),

  // Education
  { key: "collegeSchool", label: "College School", group: "Education", sponsorVisible: true, weight: 1.8, get: (r) => s(r).college_school?.school_name ?? null },
  { key: "course", label: "Course", group: "Education", sponsorVisible: true, weight: 1.8, get: (r) => s(r).college_program_name ?? null },
  { key: "yearLevel", label: "Year Level", group: "Education", sponsorVisible: true, type: "number", weight: 0.6, get: (r) => s(r).college_year_level ?? null },
  // Key kept as "gwa" for existing report requests; it is the college GWA (1.0-5.0).
  { key: "gwa", label: "College GWA", group: "Education", sponsorVisible: true, type: "number", weight: 0.6, get: (r) => num(s(r).college_gwa) },
  { key: "shsGwa", label: "SHS GWA", group: "Education", sponsorVisible: true, type: "number", weight: 0.6, get: (r) => num(s(r).shs_gwa) },
  { key: "collegeAwardHonor", label: "College Award/Honor", group: "Education", sponsorVisible: true, weight: 1.2, get: (r) => s(r).college_award_honor ?? null },
  { key: "collegeOrganization", label: "College Organization", group: "Education", sponsorVisible: true, weight: 1.2, get: (r) => s(r).college_organization ?? null },
  { key: "g12SchoolName", label: "G12 School", group: "Education", sponsorVisible: true, weight: 1.8, get: (r) => s(r).g12_school_name ?? null },
  { key: "g12AcademicStrand", label: "G12 Strand", group: "Education", sponsorVisible: true, weight: 0.9, get: (r) => s(r).g12_academic_strand ?? null },
  { key: "g12ProgramName", label: "G12 Program", group: "Education", sponsorVisible: true, weight: 1.2, get: (r) => s(r).g12_program_name ?? null },
  { key: "g12AwardHonor", label: "G12 Award/Honor", group: "Education", sponsorVisible: true, weight: 1.2, get: (r) => s(r).g12_award_honor ?? null },
  { key: "g12YearOfGraduation", label: "G12 Year Graduated", group: "Education", sponsorVisible: true, type: "number", weight: 0.7, get: (r) => s(r).g12_year_of_graduation ?? null },

  ...parentFields("father", "Father", (st) => [st.father_first_name, st.father_middle_name, st.father_last_name, st.father_extension]),
  ...parentFields("mother", "Mother", (st) => [st.mother_maiden_first_name, st.mother_maiden_middle_name, st.mother_maiden_last_name]),
  ...parentFields("guardian", "Guardian", (st) => [st.guardian_first_name, st.guardian_middle_name, st.guardian_last_name, st.guardian_extension]),

  // Family
  { key: "numberOfSiblings", label: "Number of Siblings", group: "Family", sponsorVisible: false, type: "number", weight: 0.7, get: (r) => s(r).number_of_siblings ?? null },
  { key: "combinedFamilyIncome", label: "Combined Family Income", group: "Family", sponsorVisible: false, type: "money", weight: 1.1, get: (r) => combinedIncome(s(r)) },

  // Emergency contact
  { key: "emergencyContactName", label: "Name", group: "Emergency Contact", sponsorVisible: false, weight: 1.6, get: (r) => s(r).emergency_contact_name ?? null },
  { key: "emergencyContactNumber", label: "Number", group: "Emergency Contact", sponsorVisible: false, weight: 1, get: (r) => s(r).emergency_contact_number ?? null },
  { key: "emergencyContactRelationship", label: "Relationship", group: "Emergency Contact", sponsorVisible: false, weight: 1, get: (r) => s(r).emergency_contact_relationship ?? null },

  // Lifecycle
  { key: "statusRemarks", label: "Status Remarks", group: "Lifecycle", sponsorVisible: true, weight: 2, get: (r) => r.status_remarks ?? null },
  { key: "statusDate", label: "Status Date", group: "Lifecycle", sponsorVisible: true, type: "date", weight: 0.9, get: (r) => toManilaDateString(r.status_changed_at) },
];

export const ADHOC_FIELD_MAP: Map<string, ReportField> = new Map(ADHOC_FIELDS.map((f) => [f.key, f]));

// Column header shown in reports. Labels repeated across groups ("Name",
// "Income", "Street") are prefixed with their group so columns stay distinct.
const AMBIGUOUS_GROUPS = new Set(["Permanent Address", "Current Address", "Father", "Mother", "Guardian", "Emergency Contact"]);
export const fieldHeader = (f: ReportField): string =>
  AMBIGUOUS_GROUPS.has(f.group) ? `${f.group} ${f.label}` : f.label;

export const fieldsForRole = (isSponsor: boolean): ReportField[] =>
  isSponsor ? ADHOC_FIELDS.filter((f) => f.sponsorVisible) : ADHOC_FIELDS;
