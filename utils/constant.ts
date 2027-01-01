// Allowed Senior High School academic strands for g12AcademicStrand.
export const ACADEMIC_STRANDS = ['ABM', 'STEM', 'HUMSS', 'GAS', 'TVL'] as const;

// Allowed award/honor distinctions for g12AwardHonor and collegeAwardHonor.
export const AWARD_HONORS = [
  'With Highest Honor',
  'With High Honor',
  'With Honor',
  'Sports Excellence Award',
] as const;

export const ERROR_MESSAGES = {
    INVALID_REQUEST: 'The request is invalid.',
    NOT_FOUND: 'Resource not found',
    RESOURCE_FILE_UNAVAILABLE: 'The file for this resource is not available',
    UNAUTHORIZED: 'Access denied',
    NON_STUDENT_UNAUTHORIZED: 'Access denied only student can access this api',
    SERVER_ERROR: 'An unexpected error occurred',
    INVALID_NAME: 'Name is required',
    INVALID_ID: 'Invalid or missing category ID',
    INVALID_HEADER: 'Invalid Authorization in the header',
    INVALID_TOKEN: 'Invalid API Token',
    UNREADABLE_REQUEST: 'The request could not be read'
};


export const SUCCESS_MESSAGES = {
    FILE_SAVED: "File successfully saved",
    FILE_DELETED: "File successfully deleted",
    IMAGE_SAVED: "Image Saved Successfully",
    USER_DELETED: "User Successfully deleted",
    SCHOOL_DELETED: "School Successfully deleted",
    ACADEMIC_YEAR_DELETED: "Academic year Successfully deleted",
    SPONSORSHIP_DELETED: "Sponsorship Successfully deleted",
    ANNOUNCEMENT_DELETED: "Announcement Successfully deleted",
    DTS_SETUP_DELETED: "Setup record successfully deleted",
    DTS_DRAFT_DELETED: "Draft track successfully deleted"
}

export enum APPLICATION_STAGE {
    POOLING = "POOLING", 
    APPLICATION_LIST = "APPLICATION_LIST",
    RANKING_SELECTION = "RANKING_SELECTION",
    FINAS_PROPER = "FINAS_PROPER"
}

export enum APPLICATION_STATUS {
    // Pooling Stage Statuses
    PENDING_POOLING = "PENDING_POOLING",
    FOLLOW_UP = "FOLLOW_UP",
    COMPLETE = "COMPLETE",
    REJECTED = "REJECTED", // Common, used in multiple stages

    // Application List Stage Statuses
    PENDING_APPLICATION_LIST = "PENDING_APPLICATION_LIST",
    APPROVED = "APPROVED",

    // Ranking Selection Stage Statuses
    PENDING_RANKING_SELECTION = "PENDING_RANKING_SELECTION",
    RANKED = "RANKED",
    NOT_QUALIFIED = "NOT_QUALIFIED",

    // Final Selection Stage Statuses. AWARDED is also the "Active" grantee
    // state surfaced by the Monitoring List (Awarded == Active).
    AWARDED = "AWARDED",

    // Post-award Monitoring (grantee lifecycle) Statuses
    DELISTED = "DELISTED",
    GRADUATED = "GRADUATED",

    // Turned the award down; frees the seat.
    DECLINED = "DECLINED",
}

// The grantee base set surfaced by the Monitoring List. A student becomes a
// grantee the moment they are AWARDED (which the list presents as "Active") and
// stays a grantee through delisting/graduation.
/** Badge text for a sponsorship's application state (Setup Manager list and landing page). */
export const SPONSORSHIP_APPLICATION_LABEL = {
  OPEN: 'Application Open',
  CLOSED: 'Application Closed',
} as const;

export const GRANTEE_STATUSES: APPLICATION_STATUS[] = [
    APPLICATION_STATUS.AWARDED,
    APPLICATION_STATUS.DELISTED,
    APPLICATION_STATUS.GRADUATED,
];

// Remarks are only required when the coordinator gives a negative / needs-action
// decision. Positive statuses (COMPLETE/accepted, APPROVED, RANKED, AWARDED,
// PENDING_*) do not require a reason.
export const STATUSES_REQUIRING_REMARKS: APPLICATION_STATUS[] = [
    APPLICATION_STATUS.REJECTED,
    APPLICATION_STATUS.FOLLOW_UP,
    APPLICATION_STATUS.NOT_QUALIFIED,
];

// Document Tracking System (DTS) lifecycle. Mirrors the dts_track_status
// Prisma enum. Transitions are enforced server-side in documentTracking/service.
export const TRACK_STATUS = {
    DRAFT: "DRAFT",
    SUBMITTED: "SUBMITTED",
    IN_PROCESSED: "IN_PROCESSED",
    FORWARDED: "FORWARDED",
    RETURNED: "RETURNED",
    DONE: "DONE",
} as const;
export type TrackStatus = typeof TRACK_STATUS[keyof typeof TRACK_STATUS];

// Mirrors the dts_history_action Prisma enum.
export const TRACK_HISTORY_ACTION = {
    CREATED: "CREATED",
    SUBMITTED: "SUBMITTED",
    ACCEPTED: "ACCEPTED",
    FORWARDED: "FORWARDED",
    RETURNED: "RETURNED",
    DONE: "DONE",
} as const;
export type TrackHistoryAction = typeof TRACK_HISTORY_ACTION[keyof typeof TRACK_HISTORY_ACTION];

// Actions a user can take on a track. SUBMIT/EDIT belong to the creator side;
// ACCEPT/FORWARD/RETURN/DONE belong to the office currently holding the track.
export const TRACK_ACTION = {
    EDIT: "EDIT",
    SUBMIT: "SUBMIT",
    ACCEPT: "ACCEPT",
    FORWARD: "FORWARD",
    RETURN: "RETURN",
    DONE: "DONE",
} as const;
export type TrackAction = typeof TRACK_ACTION[keyof typeof TRACK_ACTION];

// Role that owns DTS track creation. Office users (any role, typically the
// seeded "DTS Officer") act on tracks through their users.dts_office_id.
export const DTS_CREATOR_ROLES = ['system admin', 'financial assistance coordinator'];
export const DTS_TRACK_NUMBER_PREFIX = 'DTS';

export enum EvaluationStatus {
    PENDING = "PENDING",
    PASSED = "PASSED",
    FAILED = "FAILED",
}

export enum TableEnum {
    STUDENT = 'student',
    SPONSORSHIP_APPLICATION = 'sponsorshipApplications',
}

export enum ColumnEnum {
    // Academic
    SHS_GWA = 'shs_gwa',
    COLLEGE_GWA = 'college_gwa',
    COLLEGE_YEAR_LEVEL = 'college_year_level',
    G12_YEAR_OF_GRADUATION = 'g12_year_of_graduation',

    // Family & Income
    FATHER_INCOME = 'father_income',
    MOTHER_INCOME = 'mother_income',
    GUARDIAN_INCOME = 'guardian_income',
    NUMBER_OF_SIBLINGS = 'number_of_siblings',

    // Physical/Identity
    IS_SOLO_PARENT = 'is_solo_parent',
    IS_CHILD_OF_SOLO_PARENT = 'is_child_of_solo_parent',
    IS_INDIGENOUS_PEOPLE = 'is_indigenous_people',
    IS_SPED = 'is_sped',
    IS_PWD = 'is_pwd',

    // Sponsorship Application Specific
    INTERVIEW_STATUS = 'interview_status',
    EXAM_STATUS = 'exam_status',

    // gender specific
    SEX = 'sex'
}

export const TableColumnMap: Record<TableEnum, ColumnEnum[]> = {
    [TableEnum.STUDENT]: [
        // Academic
        ColumnEnum.SHS_GWA,
        ColumnEnum.COLLEGE_GWA,
        ColumnEnum.COLLEGE_YEAR_LEVEL,
        ColumnEnum.G12_YEAR_OF_GRADUATION,

        // Family & Income
        ColumnEnum.FATHER_INCOME,
        ColumnEnum.MOTHER_INCOME,
        ColumnEnum.GUARDIAN_INCOME,
        ColumnEnum.NUMBER_OF_SIBLINGS,

        // Physical/Identity
        ColumnEnum.IS_SOLO_PARENT,
        ColumnEnum.IS_CHILD_OF_SOLO_PARENT,
        ColumnEnum.IS_INDIGENOUS_PEOPLE,
        ColumnEnum.IS_SPED,
        ColumnEnum.IS_PWD,
    ],
    [TableEnum.SPONSORSHIP_APPLICATION]: [
        ColumnEnum.INTERVIEW_STATUS,
        ColumnEnum.EXAM_STATUS,
    ],
};

/**
 * Columns whose ranking direction is fixed by their scale. A criterion on one of these always
 * gets this preference, whatever the coordinator picked: SHS GWA (75-100) higher is better,
 * College GWA (1.0-5.0) lower is better.
 */
export const FIXED_PREFERENCE_COLUMNS: Partial<Record<ColumnEnum, 'MIN' | 'MAX'>> = {
    [ColumnEnum.SHS_GWA]: 'MAX',
    [ColumnEnum.COLLEGE_GWA]: 'MIN',
};

/** Fills {placeholders} in a message template. */
export const formatMessage = (template: string, values: Record<string, string | number>): string =>
    template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? `{${key}}`));

export const VALIDATION_MESSAGES = {
    GRANTEE_NOT_FOUND: 'Grantee application not found',
    GRANTEE_NOT_ACTIVE: 'Only an active grantee can be delisted or graduated',
    INVALID_GRANTEE_STATUS: 'Grantee status must be DELISTED or GRADUATED',
    DELIST_REMARKS_REQUIRED: 'Remarks are required when delisting a grantee',
    GRADUATION_DATE_INVALID: 'Graduation date must be a valid date in YYYY-MM-DD format',
    GRADUATION_DATE_ONLY_FOR_GRADUATED: 'Graduation date can only be given when the status is GRADUATED',
    GRADUATION_DATE_IN_FUTURE: 'Graduation date cannot be in the future',
    GRADUATION_DATE_BEFORE_SPONSORSHIP: 'Graduation date cannot be earlier than the start of the sponsorship',
    REPORT_FORMAT_INVALID: 'Format must be json, pdf or xlsx',
    REPORT_GRANTEE_TYPE_INVALID: 'Grantee type must be all, active, delisted or graduated',
    REPORT_AVAILABILITY_INVALID: 'Availability must be available or full',
    REPORT_ACADEMIC_YEAR_INVALID: 'Academic year must be in YYYY-YYYY format, for example 2026-2027',
    REPORT_ACADEMIC_YEAR_NOT_FOUND: 'No academic year matches the selected academic year and semester',
    REPORT_SEMESTER_INVALID: 'Semester must be 1 (1st Semester), 2 (2nd Semester) or 3 (Summer)',
    REPORT_SEMESTER_REQUIRES_YEAR: 'An academic year is required when filtering by semester',
    REPORT_YEAR_LEVELS_INVALID: 'Year levels must be whole numbers from 1 to 5',
    REPORT_SPONSORSHIP_IDS_INVALID: 'Sponsorship IDs must be valid UUIDs',
    REPORT_SPONSORSHIP_FORBIDDEN: 'You can only report on your own sponsorships',
    REPORT_FIELDS_REQUIRED: 'Select at least one field for the ad hoc report',
    REPORT_FIELD_UNKNOWN: 'Unknown report field',
    REPORT_FIELD_FORBIDDEN: 'You are not allowed to include this report field',
    REPORT_SORT_INVALID: 'Sort must be in the form <field>:asc or <field>:desc using a selectable field',
    REPORT_PDF_TOO_MANY_COLUMNS: 'PDF reports can have at most 12 columns. Choose fewer fields or export to Excel (xlsx)',
    REPORT_TOO_MANY_ROWS: 'This export has more than 5000 rows. Narrow the filters and try again',
    FIRST_NAME_REQUIRED: 'First name is required and should be a string',
    LAST_NAME_REQUIRED: 'Last name is required and should be a string',
    EMAIL_INVALID: 'Invalid email address',
    USERNAME_INVALID: 'Invalid Username',
    MOBILE_NUMBER_INVALID: 'Mobile number must be 11 digits and start with 09',
    SEX_INVALID: 'Sex must be Male, Female, or Other',
    BIRTHDATE_INVALID: 'Birthdate must be a valid date',
    HEIGHT_INVALID: 'Height must be a positive number',
    WEIGHT_INVALID: 'Weight must be a positive number',
    PERMANENT_ADDRESS_REQUIRED: 'Permanent street is required',
    PERMANENT_BRG_ID_INVALID: 'Permanent barangay ID must be an integer',
    PERMANENT_BRG_ID_NOT_FOUND: 'Permanent barangay ID not found in the system',
    PERMANENT_CITYMUN_ID_INVALID: 'Permanent city municipality ID must be an integer',
    PERMANENT_CITYMUN_ID_NOT_FOUND: 'Permanent city municipality ID not found in the system',
    PERMANENT_PROVINCE_ID_INVALID: 'Permanent province ID must be an integer',
    PERMANENT_PROVINCE_ID_NOT_FOUND: 'Permanent province ID not found in the system',
    PERMANENT_REGION_ID_INVALID: 'Permanent region ID must be an integer',
    PERMANENT_REGION_ID_NOT_FOUND: 'Permanent region ID not found in the system',
    CURRENT_ADDRESS_REQUIRED: 'Current street is required',
    CURRENT_BRG_ID_INVALID: 'Current barangay ID must be an integer',
    CURRENT_BRG_ID_NOT_FOUND: 'Current barangay ID not found in the system',
    CURRENT_CITYMUN_ID_INVALID: 'Current city municipality ID must be an integer',
    CURRENT_CITYMUN_ID_NOT_FOUND: 'Current city municipality ID not found in the system',
    CURRENT_PROVINCE_ID_INVALID: 'Current province ID must be an integer',
    CURRENT_PROVINCE_ID_NOT_FOUND: 'Current province ID not found in the system',
    CURRENT_REGION_ID_INVALID: 'Current region ID must be an integer',
    CURRENT_REGION_ID_NOT_FOUND: 'Current region ID not found in the system',
    EMERGENCY_CONTACT_NAME_REQUIRED: 'Emergency contact name is required',
    EMERGENCY_CONTACT_NUMBER_INVALID: 'Emergency contact number must be a valid phone number',
    EMERGENCY_CONTACT_RELATIONSHIP_INVALID: 'Emergency contact relationship must be a string',
    G12_ACADEMIC_STRAND_REQUIRED: 'G12 academic strand is required',
    G12_ACADEMIC_STRAND_INVALID: 'G12 academic strand must be one of: ABM, STEM, HUMSS, GAS, TVL',
    AWARD_HONOR_INVALID: 'award/honor must be one of: With Highest Honor, With High Honor, With Honor, Sports Excellence Award',
    G12_PROGRAM_NAME_REQUIRED: 'G12 program name is required',
    G12_YEAR_OF_GRADUATION_INVALID: 'G12 year of graduation must be a valid year',
    G12_SCHOOL_ID_INVALID: 'G12 school ID must be an integer',
    G12_SCHOOL_ID_NOT_FOUND: 'G12 school ID not found in the system',
    G12_SCHOOL_NAME_INVALID: 'G12 school name must be a string',
    COLLEGE_PROGRAM_NAME_REQUIRED: 'College program name is required',
    COLLEGE_YEAR_LEVEL_INVALID: 'College year level must be a whole number from 1 to 5',
    COLLEGE_SCHOOL_ID_INVALID: 'College school ID must be an integer',
    COLLEGE_SCHOOL_ID_NOT_FOUND: 'College school ID not found in the system',
    FATHER_FIRST_NAME_REQUIRED: 'Father\'s first name is required',
    FATHER_LAST_NAME_REQUIRED: 'Father\'s last name is required',
    FATHER_OCCUPATION_REQUIRED: 'Father\'s occupation is required',
    FATHER_MOBILE_NUMBER_INVALID: 'Father\'s mobile number must be valid',
    MOTHER_FIRST_NAME_REQUIRED: 'Mother\'s first name is required',
    MOTHER_LAST_NAME_REQUIRED: 'Mother\'s last name is required',
    MOTHER_OCCUPATION_REQUIRED: 'Mother\'s occupation is required',
    MOTHER_MOBILE_NUMBER_INVALID: 'Mother\'s mobile number must be valid',
    GUARDIAN_FIRST_NAME_REQUIRED: 'Guardian\'s first name is required',
    GUARDIAN_LAST_NAME_REQUIRED: 'Guardian\'s last name is required',
    GUARDIAN_OCCUPATION_REQUIRED: 'Guardian\'s occupation is required',
    GUARDIAN_MOBILE_NUMBER_INVALID: 'Guardian\'s mobile number must be valid',
    SIBLINGS_REQUIRED: 'Siblings must be an array of sibling objects',
    SIBLING_NAME_REQUIRED: 'Sibling name is required',
    SIBLING_BIRTHDATE_INVALID: 'Sibling birthdate must be a valid date (YYYY-MM-DD) and not in the future',
    SIBLING_AGE_INVALID: 'Sibling age must be a positive integer',
    SIBLING_STATUS_REQUIRED: 'Sibling status must be one of: Single, Married, Widowed, Divorced',
    SIBLING_LIVING_WITH_PARENTS_INVALID: 'Please answer whether the sibling lives with your parents',
    SIBLING_OWN_HOUSE_INVALID: 'Please answer whether the sibling owns a house',
    PASSWORD_EMPTY: "Invalid Password",
    EMAIL_IN_USE: "Email Already Used",
    USERNAME_IN_USE: "Username Already Used",
    PASSWORD_REQUIRED: "Password Required",
    PASSWORD_LENGTH: "Password Minimum length is 6",
    CURRENT_PASSWORD_REQUIRED: "Current password is required",
    CURRENT_PASSWORD_WRONG: "Current password is incorrect",
    LOGIN_FAILED: "Invalid username or password",
    TOO_MANY_ATTEMPTS: "Too many attempts. Try again in 15 minutes.",
    CANNOT_DELETE_SELF: "You cannot delete your own account",
    PASSWORD_MISMATCH: "Password Mismatch",
    INVALID_ROLE: "Invalid Role",
    INVALID_MOBILE_NUMBER: "Invalid Phone Number",
    INVALID_FILE_TYPE: "File must be pdf or docs",
    INVALID_IMG_TYPE: "File must be png, jpeg or jpg",
    MISSING_FILE_TYPE_ID: "File type ID is required",
    INVALID_FILE_TYPE_ID: "File type ID is Invalid",
    INVALID_REGION: "Region code must be a string",
    MISSING_REGION: "Region code is required",
    NOT_FOUND_REGION: "Region does not exist in the system",
    INVALID_PROVINCE: "Province code must be a string",
    MISSING_PROVINCE: "Province code is required",
    NOT_FOUND_PROVINCE: "Province does not exist in the system",
    INVALID_CITYMUN: "City/Municipality code must be a string",
    MISSING_CITYMUN: "City/Municipality code is required",
    NOT_FOUND_CITYMUN: "City/Municipality does not exist in the system",
    FILE_ID_REQUIRED: "File Id is Required",
    FILE_ID_NOT_FOUND: "File not found",
    NO_FILE: "No file uploaded",
    FILE_CONTENT_INVALID: "The file's content does not match its type",
    STUDENT_ID_REQUIRED: "Student Id is Required",
    STUDENT_NOT_FOUND: "Student not found",
    USER_ID_REQUIRED: "userId is required",
    STUDENT_ALREADY_APPLIED: "Student already applied",
    USER_NOT_FOUND: " User not found",
    USER_NO_STUDENT_INFO: "User don't have student information",
    SCHOOL_ID_REQUIRED: "School Id is Required",
    SCHOOL_ID_NOT_FOUND: "School Id is not found in the system",
    BRG_ID_INVALID: 'Permanent barangay ID must be an integer',
    BRG_ID_NOT_FOUND: 'Permanent barangay ID not found in the system',
    CITYMUN_ID_INVALID: 'Permanent city municipality ID must be an integer',
    CITYMUN_ID_NOT_FOUND: 'Permanent city municipality ID not found in the system',
    PROVINCE_ID_INVALID: 'Permanent province ID must be an integer',
    PROVINCE_ID_NOT_FOUND: 'Permanent province ID not found in the system',
    SCHOOL_NAME_INVALID: 'School name invalid',
    SCHOOL_NAME_ALREADY_EXIST: 'School name already exist',
    SCHOOL_TYPE_INVALID: 'schoolType must be either "private" or "public"',
    ACADEMIC_YEAR_START_REQUIRED: "academicYearStart is required",
    ACADEMIC_YEAR_END_REQUIRED: "academicYearEnd is required",
    ACADEMIC_YEAR_TERM_REQUIRED: "schoolTerm is required and must be 1 (1st Semester), 2 (2nd Semester) or 3 (Summer)",
    ACADEMIC_YEAR_DATE_FROM_REQUIRED: "dateFrom is required",
    ACADEMIC_YEAR_DATE_TO_REQUIRED: "dateTo is required",
    ACADEMIC_YEAR_ALREADY_EXISTS: "Academic year already exists",
    ACADEMIC_YEAR_ID_REQUIRED: "AcademicYearId is required",
    ACADEMIC_YEAR_IN_USE: "This academic year has scholarships and cannot be deleted",
    ACADEMIC_YEAR_ID_NOT_FOUND: "AcademicYearId not found",
    SPONSORSHIP_ID_REQUIRED: "sponsorshipId is required",
    SPONSORSHIP_ID_NOT_FOUND: "sponsorshipId not found",
    SPONSORSHIP_ALLOWANCE_OVER_FUND: "Allowance per student cannot be more than the fund allocation",
    SPONSORSHIP_NAME_REQUIRED: "name is required for sponsorship",
    SPONSORSHIP_NAME_INVALID: "Sponsorship with the same name and batch number already exist",
    SPONSORSHIP_DURATION_FROM_REQUIRED: "durationFrom is required and must be date",
    SPONSORSHIP_DURATION_TO_REQUIRED: "durationTo is required and must be date",
    SPONSORSHIP_DURATION_INVALID: "durationTo is less than durationFrom",
    SPONSORSHIP_BATCH_NUMBER_REQUIRED: "batchNumber is required",
    SPONSORSHIP_LIMIT_REQUIRED: "limit is required or must be greater then zero",
    SPONSORSHIP_SLOT_REQUIRED: "slot is required or must be greater then zero",
    SPONSORSHIP_FUND_ALLOCATION_REQUIRED: "fundAllocation is required",
    SPONSORSHIP_SPONSOR_ID_REQUIRED: "sponsorId is required for sponsorship",
    SPONSORSHIP_SPONSOR_ID_INVALID: "sponsorId is invalid or the user is not a sponsor",
    SPONSORSHIP_ACADEMIC_YEAR_ID_REQUIRED: "academicYearId is required for sponsorship",
    SPONSORSHIP_ACADEMIC_YEAR_ID_INVALID: "academicYearId is invalid",
    SPONSORSHIP_SCHOOL_REQUIRED: "sponsorshipSchool is required",
    SPONSORSHIP_SCHOOL_INVALID: "One of the school id given is invalid or does not exist in the system",
    SPONSORSHIP_REQUIREMENTS_REQUIRED: "sponsorshipRequirements is required",
    SPONSORSHIP_REQUIREMENTS_INVALID: "One of the file id in the requirements is invalid or does not exist in the system",
    SPONSORSHIP_FUND_ALLOCATION_INVALID: "fundAllocation must be greater than 0",
    SPONSORSHIP_ALLOWANCE_PER_STUDENT_INVALID: "allowancePerStudent must be greater than 0",
    SPONSORSHIP_FILTER_STATUS_INVALID: "status must be one of: OPEN, CLOSED, COMPLETED",
    SPONSORSHIP_STATUS_INVALID: "status must be one of: OPEN, CLOSED, COMPLETED",
    SPONSORSHIP_IS_ACTIVE_INVALID: "isActive must be true or false",
    SPONSORSHIP_FILTER_BATCH_INVALID: "batch_number must be a positive whole number",
    SPONSORSHIP_NOT_OPEN: "This sponsorship is not accepting applications",
    ELIGIBILITY_SCHOOL_NOT_SET: "Complete your profile: set your college school to apply to this sponsorship",
    ELIGIBILITY_SCHOOL_MISMATCH: "This sponsorship is only for students of specific schools",
    ELIGIBILITY_DECLARATION_MISSING: "Complete your profile: answer whether you currently have another scholarship",
    ELIGIBILITY_HAS_EXISTING_SCHOLARSHIP: "This sponsorship does not accept students who already have a scholarship",
    SPONSORSHIP_ALLOW_EXISTING_INVALID: "allowExistingScholarship must be true or false",
    SPONSORSHIP_MAX_INCOME_INVALID: "maxFamilyIncome must be a number that is 0 or more",
    SPONSORSHIP_MIN_SHS_GWA_INVALID: "minShsGwa must be from 75 to 100",
    SPONSORSHIP_MAX_COLLEGE_GWA_INVALID: "maxCollegeGwa must be from 1.0 to 5.0",
    SPONSORSHIP_CITYMUN_INVALID: "citymunIds must be a list of existing city or municipality ids",
    EXTERNAL_SCHOLARSHIP_INVALID: "Please answer whether you currently have another scholarship",
    EXTERNAL_SCHOLARSHIP_NAME_REQUIRED: "Please enter the name of your other scholarship (up to 255 characters)",
    ANN_SPON_NOT_OPEN: "Announcements can only be linked to a sponsorship that is accepting applications",
    SPONSORSHIP_FILTER_ACADEMIC_YEAR_ID_INVALID: "academic_year_id must be a valid UUID",
    SPONSORSHIP_FILTER_SPONSOR_ID_INVALID: "sponsor_id must be a valid UUID",
    SPONSORSHIP_FILTER_DURATION_FROM_INVALID: "duration_from must be a valid ISO 8601 date",
    SPONSORSHIP_FILTER_DURATION_TO_INVALID: "duration_to must be a valid ISO 8601 date",
    REMARKS_REQUIRED: 'remarks is required',
    STUDENT_NOT_APPLIED: "Student don't have any application on this sponsorship",
    APP_STAGE_PARAM_REQUIRED: "applicationStage is required",
    APP_STAGE_PARAM_INVALID: "Invalid applicationStage. Allowed values are: POOLING | APPLICATION_LIST | RANKING_SELECTION | FINAS_PROPER",
    APP_STAGE_REQUIRED: "appStage is required",
    APP_STATUS_REQUIRED: "appStatus is required",
    APP_STAGE_INVALID: "Invalid appStage. Allowed values are: POOLING | APPLICATION_LIST | RANKING_SELECTION | FINAS_PROPER",
    APP_STATUS_INVALID: "Invalid appStatus",
    INVALID_STATUS_FOR_STAGE: "Invalid appStatus for",
    INTERVIEW_STATUS_INVALID: "Invalid interview status",
    EXAM_STATUS_INVALID: "Invalid exam status",
    FORBIDDEN_INTERVIEW_EXAM_CHANGES: "You can only change interview/exam status in application list stage",
    ANN_TITLE_INVALID: "Title must be a string",
    ANN_TITLE_REQUIRED: "Title is required",
    ANN_CONTENT_INVALID: "Content must be a string",
    ANN_CONTENT_REQUIRED: "Content is required",
    ANN_CAPTION_INVALID: "Caption must be a string",
    ANN_CAPTION_REQUIRED: "Caption is required",
    ANN_MUN_EMPTY: "targetMunicipalitys must be a non-empty array",
    ANN_MUN_INVALID_ITEMS: "Each targetMunicipality must be a number",
    ANN_SPON_INVALID_ID: "sponsorshipId must be a valid UUID",
    ANN_CITYMUN_ID_NOT_FOUND: 'municipality ID not found in the system',
    ANN_MUN_INVALID_FORMAT: 'municipality ID array must be string of array',
    ANN_ID_REQUIRED: 'Announcement ID is required',
    ANN_NOT_FOUND: 'Announcement not found or your not the owner',
    SHS_GWA_INVALID: 'Senior High GWA must be a number from 75 to 100',
    COLLEGE_GWA_INVALID: 'College GWA must be a number from 1.0 to 5.0',
    CRITERIA_GWA_ALONE: 'A GWA criterion must use only one GWA column (Senior High or College), not combined with other columns',
    BATCH_NO_REQUIRED: "Batch No Required",
    BATCH_NO_NOT_EXIST: "Sponsorship don't have this batch no",
    SCHEDULE_TYPE_REQUIRED: "scheduleType is required",
    SCHEDULE_TYPE_INVALID: "scheduleType must be either TEST or INTERVIEW",
    LOCATION_REQUIRED: "location is required",
    SCHEDULE_QUOTA_REQUIRED: "scheduleQuota is required",
    SCHEDULE_QUOTA_INVALID: "scheduleQuota must be a number greater than or equal to 1",
    BATCH_CODE_REQUIRED: "batchCode is required",
    EXAMINATION_TYPE_REQUIRED: "examinationType is required",
    EXAMINATION_TYPE_INVALID: "examinationType must be either ONSITE or ONLINE",
    PROCTOR_INTERVIEWER_REQUIRED: "proctorInterviewer is required",
    START_DATE_REQUIRED: "startDate is required",
    START_DATE_INVALID: "startDate must be a valid datetime",
    END_DATE_REQUIRED: "endDate is required",
    END_DATE_INVALID: "endDate must be a valid datetime",
    END_DATE_INVALID_FORMAT: "Invalid date format",
    END_DATE_BEFORE_START_DATE: "endDate must be greater than startDate",
    SCHED_ID_REQUIRED: "scheduleId is required",
    SCHED_NOT_FOUND: "Schedule doesn't exist",
    SCHEDULE_DELETED: "Schedule succesfully deleted",
    CRIT_CAT_INVALID_ID: "Criterion Category Invalid Id",
    CRIT_CAT_NOT_FOUND: "Criterion Category Not Found",
    CRITERIA_ARRAY_EMPTY: "Criteria must be a non-empty array",
    CRITERIA_NAME_INVALID: 'Each criteria item must have a valid name',
    CRITERIA_LABEL_INVALID: 'Each criteria item must have a valid label',
    CRITERIA_DATASOURCE_INVALID: 'Each criteria item must have a valid dataSource (COLUMN, CUSTOM_INPUT, COMPUTED)',
    CRITERIA_FORMULATYPE_INVALID: 'Each criteria item must have a valid formulaType',
    CRITERIA_PREFERENCE_INVALID: 'Each criteria item must have a valid preference (MIN or MAX)',
    CRITERIA_REQUIREDCOLUMN_INVALID: 'COLUMN and COMPUTED data source criteria must have at least one requiredColumn',
    CRITERIA_REQUIREDCOLUMN_TABLE_INVALID: 'Each requiredColumn for COLUMN or COMPUTED data sources must include a valid table name from the database.',
    CRITERIA_REQUIREDCOLUMN_COLUMN_INVALID: 'Each requiredColumn for COLUMN or COMPUTED data sources must include a valid column that exists within the specified table.',
    CRITERIA_ARRAY_INVALID: 'Criteria must be an array',
    PAIRWISE_ARRAY_EMPTY: 'Pairwise Array must not be empty',
    PAIRWISE_CRITERIA_A_INVALID: 'Please review Criteria A if its valid',
    PAIRWISE_CRITERIA_B_INVALID: 'Please review Criteria B if its valid',
    PAIRWISE_VALUE_INVALID: 'Pairwise comparison value between A and b must be an integer from 1 to 9',
    PAIRWISE_INCOMPLETE: 'Every pair of criteria must be compared exactly once. Missing: {pairs}',
    PAIRWISE_SAME_CRITERION: 'A criterion cannot be compared with itself',
    PAIRWISE_INCONSISTENT: 'The comparisons are inconsistent (CR = {cr}; it must be 0.10 or less). Start by reviewing "{a}" vs "{b}": you rated it {given}, the other comparisons imply about {implied}.',
    RANKING_NO_CRITERIA: 'Ranking is not possible yet: set up the criteria and their pairwise comparisons for this sponsorship first.',
    RANKING_INCOMPLETE: 'Ranking is blocked: not every pair of criteria has been compared. Update the criteria first.',
    RANKING_NO_APPLICANTS: 'There are no applicants waiting in Ranking Selection to rank.',
    RANKING_ALL_EXCLUDED: 'Nobody can be ranked: every applicant fails an eligibility rule or is missing a value for a criterion.',
    RULE_DATA_MISSING: 'No value for {field}.',
    RULE_INCOME_TOO_HIGH: 'Family income is {actual}; the maximum is {required}.',
    RULE_SHS_GWA_TOO_LOW: 'SHS GWA is {actual}; the minimum is {required}.',
    RULE_COLLEGE_GWA_TOO_LOW: 'College GWA is {actual}; it must be {required} or better.',
    RULE_RESIDENCY_MISMATCH: 'Permanent address is not in: {required}.',
    RULE_DOCUMENT_MISSING: 'Required document not uploaded: {required}.',
    MATCHING_NAME_REQUIRED: 'name is required and must be at most 255 characters',
    MATCHING_SPONSORSHIPS_INVALID: 'sponsorshipIds must list at least 2 different sponsorships',
    MATCHING_ID_INVALID: '{field} must be a valid UUID',
    MATCHING_REASON_REQUIRED: 'reason is required and must be at most 1000 characters',
    MATCHING_OUTCOME_INVALID: 'outcome must be one of: AWARDED | WAITLISTED | CONFLICT_SKIPPED | INELIGIBLE | EXCLUDED | DECLINED',
    MATCHING_RUN_NOT_FOUND: 'Matching run not found.',
    MATCHING_NOT_DRAFT: 'Only a draft matching run can be changed.',
    MATCHING_NOT_CONFIRMED: 'This is only possible while the matching run is confirmed.',
    MATCHING_OUTDATED: 'Seats, rankings or applications changed since this draft was calculated. Recalculate it and review the new result before confirming.',
    MATCHING_RUN_ACTIVE: 'This scholarship is part of the matching run "{name}". Use that run, or discard or close it first.',
    MATCHING_DIFFERENT_YEARS: 'All scholarships in a matching run must belong to the same academic year.',
    MATCHING_GRANT_NOT_FOUND: 'One or more scholarships were not found or are not handled by you.',
    MATCHING_GRANT_UNAVAILABLE: '{name}: {reason}',
    MATCHING_GRANT_NOT_RANKED: 'Finalize its ranking first.',
    MATCHING_GRANT_NO_ALLOWANCE: 'Fill in its allowance per student first.',
    MATCHING_GRANT_NO_SEATS: 'It has no free seats or not enough funds for one more student.',
    MATCHING_STUDENT_NOT_IN_RUN: 'This student is not a ranked applicant of that scholarship in this run.',
    MATCHING_OVERRIDE_EXISTS: 'This student is already excluded from that scholarship.',
    MATCHING_OVERRIDE_NOT_FOUND: 'Override not found.',
    MATCHING_NOT_AWARDED: 'This student does not hold an award from that scholarship in this run.',
    MATCHING_NOT_NEXT: 'This student is no longer the next one to replace a declined award. Reload the suggestions.',
    MATCHING_HAS_EXISTING: 'Already has a scholarship, which this one does not allow.',
    RANKING_NOT_FINALIZED: 'Finalize the ranking (with this applicant in it) before marking the applicant as ranked.',
    RANKING_REPORT_NOT_FINALIZED: 'There is no finalized ranking for this sponsorship yet.',
    RANKING_REPORT_FORMAT_INVALID: "format must be 'pdf' or 'xlsx'",
    RANKING_INCONSISTENT: 'Ranking is blocked: the criteria comparisons for this sponsorship are inconsistent (CR = {cr}; it must be 0.10 or less). Update the criteria first.',
    CRITERION_DUPLICATE: 'Duplicate criterion names are not allowed in the criteria array.',
    CUSTOM_INPUT_ARRAY_INVALID: 'Payload must be an array',
    CUSTOM_INPUT_SPON_ID_INVALID: 'sponsorshipId must be a valid UUID',
    CUSTOM_INPUT_STUD_ID_INVALID: 'studentId must be a valid UUID',
    CUSTOM_INPUT_SPON_CRIT_ID_INVALID: 'sponsorshipCriterionId must be a valid UUID',
    CUSTOM_INPUT_VALUE_INVALID: 'value must be a number',
    CUSTOM_INPUT_VALUE_EMPTY: 'value is required',
    CUSTOM_INPUT_SPON_CRIT_ID_NOT_FOUND: 'sponsorship criterion id not found',
    SLOT_FULL: "No slots available for this sponsorship.",
    LIMIT_REACHED: "The number of accepted applicants has already reached its limit.",
    APPLICATION_NOT_FOUND: "Application not found.",
    CANNOT_CANCEL_APPLICATION: "Application can only be cancelled while in the pooling stage.",
    DTS_TRACK_ID_INVALID: "trackId must be a valid UUID",
    DTS_TRACK_NOT_FOUND: "Document track not found",
    DTS_TITLE_REQUIRED: "title is required",
    DTS_TITLE_TOO_LONG: "title must be at most 255 characters",
    DTS_PARTICULARS_REQUIRED: "particulars is required",
    DTS_PROCESS_TYPE_REQUIRED: "processTypeId is required and must be a valid UUID",
    DTS_PROCESS_TYPE_INVALID: "processTypeId does not match an active process type",
    DTS_PURPOSE_REQUIRED: "purposeId is required and must be a valid UUID",
    DTS_PURPOSE_INVALID: "purposeId does not match an active process purpose",
    DTS_SPONSORSHIP_REQUIRED: "sponsorshipId is required and must be a valid UUID",
    DTS_DESTINATION_REQUIRED: "destinationId is required and must be a valid UUID",
    DTS_DESTINATION_INVALID: "destinationId does not match an active destination office",
    DTS_DESTINATION_SAME_OFFICE: "destination must be a different office from the one currently holding the track",
    DTS_REMARKS_REQUIRED: "remarks is required for this action",
    DTS_SUBMIT_FLAG_INVALID: "submit must be a boolean",
    DTS_STATUS_FILTER_INVALID: "status must be one of: DRAFT | SUBMITTED | IN_PROCESSED | FORWARDED | RETURNED | DONE",
    DTS_DATE_FILTER_INVALID: "date filters must be valid ISO 8601 dates",
    DTS_ACTION_NOT_ALLOWED: "This action is not allowed for the track's current status",
    DTS_NOT_YOUR_OFFICE: "Only users of the office currently holding this track can perform this action",
    DTS_NOT_CREATOR: "Only the creator of this track can perform this action",
    DTS_NO_OFFICE: "Your account is not assigned to a DTS office",
    DTS_VIEW_FORBIDDEN: "You do not have access to this document track",
    DTS_CONFLICT: "This track was updated by someone else. Reload it and try again",
    DTS_RETURN_TARGET_NOT_FOUND: "Could not determine which office to return this track to",
    DTS_NOT_SUBMITTED: "The PDF is only available once the track has been submitted",
    DTS_SETUP_KIND_INVALID: "setup type must be one of: process-types | purposes | offices",
    DTS_SETUP_ID_INVALID: "id must be a valid UUID",
    DTS_SETUP_NOT_FOUND: "Setup record not found",
    DTS_SETUP_NAME_REQUIRED: "name is required and must be at most 150 characters",
    DTS_SETUP_NAME_EXISTS: "A record with this name already exists",
    DTS_SETUP_SORT_ORDER_INVALID: "sortOrder must be a non-negative integer",
    DTS_SETUP_IS_ACTIVE_INVALID: "isActive must be a boolean",
    DTS_SETUP_IN_USE: "This office is still holding open document tracks and cannot be deleted",
    DTS_OFFICE_ID_INVALID: "officeId must be null or the UUID of an active destination office",
};

/** Texts of a matching run, filled in with formatMessage. */
export const MATCHING_MESSAGES = {
    STAFF_AWARDED: 'Awarded: {name}.',
    STAFF_REPLACEMENT: 'Awarded from the waitlist: {name}.',
    STAFF_DECLINED: 'Declined {name}; review the suggested replacement.',
    STAFF_WAITLISTED: 'Waitlisted #{position} for {name}.',
    STAFF_CONFLICT_SKIPPED: 'Skipped for {name}: one scholarship per student.',
    STAFF_EXCLUDED: 'Excluded from {name}: {reason}',
    STAFF_NEAR_MISS: 'Near miss for {name}: {reason}',
    STAFF_INELIGIBLE: 'Not eligible for {name}: {reason}',

    STUDENT_AWARDED: 'You have been awarded {name}.',
    STUDENT_WAITLISTED: 'You are #{position} on the waitlist for {name}. You may be offered a place if someone declines.',
    STUDENT_CONFLICT_SKIPPED: 'You qualified for {name}, but each student can receive only one scholarship.',
    STUDENT_DECLINED: 'Your award from {name} was recorded as declined.',
    STUDENT_EXCLUDED: 'You were not selected for {name}. Please contact the financial assistance office for details.',
    STUDENT_INELIGIBLE: 'You were not eligible for {name}. {reason}',

    NOTIFICATION_TITLE: 'Scholarship matching result',
    NOTIFICATION_AVAILABLE: 'Your scholarship matching result is available.',

    ALERT_TIE_AT_CUTOFF: '{name}: equal ranks competed for the last seat; decided by family income, then application date.',
    ALERT_UNFILLED_SEATS: '{name}: {count} seat(s) unfilled.',
    ALERT_LEFTOVER_BUDGET: '{name}: {amount} left, not enough for one more full allowance.',
    ALERT_OVERRIDES: '{count} manual exclusion(s) were made in this run.',
};
