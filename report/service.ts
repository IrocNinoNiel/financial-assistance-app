import { PrismaClient } from "@prisma/client";
import {
  APPLICATION_STATUS,
  GRANTEE_STATUSES,
  VALIDATION_MESSAGES,
  binaryToUuid,
  extractUserFromToken,
  manilaToday,
  toManilaDateString,
  uuidToBinary,
} from "../utils";
import { getUserRole } from "../authentication/service";
import {
  ADHOC_FIELD_MAP,
  GRANT_COLUMNS,
  NAME_COLUMN,
  ReportColumn,
  academicYearLabel,
  fieldHeader,
  fieldsForRole,
  granteeName,
  semesterLabel,
  GRANTEE_STATUS_LABEL,
} from "./fields";
import { ReportTable, renderReportPdf, renderReportXlsx } from "./render";
import { getFinalizedRanking } from "../sponsorship/service";
import {
  countAwardedBySponsorshipRepo,
  countGranteesBySponsorshipRepo,
  countGranteesRepo,
  findAcademicYearsRepo,
  findGranteesRepo,
  findSponsorshipsByIdRepo,
  findSponsorshipsRepo,
  findUserNameRepo,
} from "./repository";

const prisma = new PrismaClient();

export const MAX_EXPORT_ROWS = 5000;
export const MAX_PDF_COLUMNS = 12;

export type ReportFormat = "json" | "pdf" | "xlsx";
export type GranteeType = "all" | "active" | "delisted" | "graduated";

export interface ReportFilters {
  sponsorshipIds: string[];
  academicYear: string | null;
  semester: number | null;
  yearLevels: number[];
  format: ReportFormat;
  offset: number;
  limit: number;
}

export interface AdhocRequest extends ReportFilters {
  type: GranteeType;
  fields: string[];
  sort: string | null;
}

export type ReportResult =
  | { kind: "json"; data: any }
  | { kind: "file"; buffer: Buffer; contentType: string; filename: string };

interface ReportContext {
  userId: string;
  email: string;
  isSponsor: boolean;
}

// ---------------------------------------------------------------------------
// Input normalisation (shape is already validated by middleware/validation.ts)
// ---------------------------------------------------------------------------

export const toList = (value: unknown): string[] => {
  if (value === undefined || value === null || value === "") return [];
  const items = Array.isArray(value) ? value : String(value).split(",");
  return items.map((v) => String(v).trim()).filter(Boolean);
};

const toInt = (value: unknown): number | null =>
  value === undefined || value === null || value === "" ? null : Number(value);

const paging = (query: any) => ({
  offset: query.offset && !isNaN(Number(query.offset)) ? Math.max(Number(query.offset), 0) : 0,
  limit: query.limit && !isNaN(Number(query.limit)) ? Math.min(Math.max(Number(query.limit), 1), 500) : 50,
});

export const filtersFromQuery = (query: any): ReportFilters => ({
  sponsorshipIds: toList(query.sponsorship_ids),
  academicYear: query.academic_year ? String(query.academic_year) : null,
  semester: toInt(query.semester),
  yearLevels: toList(query.year_levels).map(Number),
  format: (query.format ? String(query.format).toLowerCase() : "json") as ReportFormat,
  ...paging(query),
});

export const adhocFromBody = (body: any, query: any): AdhocRequest => ({
  sponsorshipIds: toList(body.sponsorshipIds),
  academicYear: body.academicYear ? String(body.academicYear) : null,
  semester: toInt(body.semester),
  yearLevels: toList(body.yearLevels).map(Number),
  format: (body.format ? String(body.format).toLowerCase() : "json") as ReportFormat,
  type: (body.type ? String(body.type).toLowerCase() : "all") as GranteeType,
  fields: toList(body.fields),
  sort: body.sort ? String(body.sort) : null,
  ...paging(query),
});

// ---------------------------------------------------------------------------
// Shared filter logic
// ---------------------------------------------------------------------------

const getContext = async (authHeader: string): Promise<ReportContext> => {
  const { userId, email } = extractUserFromToken(authHeader);
  const role = await getUserRole(userId);
  return { userId, email, isSponsor: role === "sponsor" };
};

// Sponsorship part of the where clause: active records, the requested IDs, and
// (for a sponsor) only their own. A sponsor naming someone else's sponsorship
// is refused rather than silently filtered out.
const sponsorshipScope = async (ctx: ReportContext, ids: string[]) => {
  const where: any = { record_status: true };
  let selected: { name: string; batch_number: number }[] = [];

  if (ids.length) {
    const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
    const found = await findSponsorshipsByIdRepo(prisma, unique.map(uuidToBinary));
    if (ctx.isSponsor) {
      const owned = new Set(
        found
          .filter((s: any) => binaryToUuid(s.sponsor_id) === ctx.userId.toLowerCase())
          .map((s: any) => binaryToUuid(s.id)),
      );
      if (unique.some((id) => !owned.has(id))) {
        throw new Error(VALIDATION_MESSAGES.REPORT_SPONSORSHIP_FORBIDDEN);
      }
    }
    selected = found as any;
    where.id = { in: unique.map(uuidToBinary) };
  }
  if (ctx.isSponsor) {
    where.sponsor_id = uuidToBinary(ctx.userId);
  }
  return { where, selected };
};

// Date range covered by the chosen academic year (and optional semester): the
// earliest start to the latest end of the matching academicYear rows.
const termRange = async (f: ReportFilters): Promise<{ from: Date; to: Date } | null> => {
  if (!f.academicYear) {
    if (f.semester) throw new Error(VALIDATION_MESSAGES.REPORT_SEMESTER_REQUIRES_YEAR);
    return null;
  }
  const [start, end] = f.academicYear.split("-").map(Number);
  const where: any = { academic_year_start: start, academic_year_end: end, record_status: true };
  if (f.semester) where.school_term = f.semester;

  const terms = await findAcademicYearsRepo(prisma, where);
  if (!terms.length) throw new Error(VALIDATION_MESSAGES.REPORT_ACADEMIC_YEAR_NOT_FOUND);

  const from = new Date(Math.min(...terms.map((t: any) => new Date(t.date_from).getTime())));
  const to = new Date(Math.max(...terms.map((t: any) => new Date(t.date_to).getTime())));
  return { from, to };
};

// "Covered during": the sponsorship's duration overlaps the term range.
const overlap = (range: { from: Date; to: Date } | null) =>
  range ? { duration_from: { lte: range.to }, duration_to: { gte: range.from } } : {};

const filterLines = (
  f: ReportFilters,
  selected: { name: string; batch_number: number }[],
  extra: string[] = [],
): string[] => {
  const sponsors = selected.length
    ? selected.map((s) => `${s.name} (Batch ${s.batch_number})`).join(", ")
    : "All";
  const year = f.academicYear
    ? `${f.academicYear}${f.semester ? `, ${semesterLabel(f.semester)}` : " (all terms)"} — covered during this period`
    : "All";
  const levels = f.yearLevels.length
    ? `${f.yearLevels.join(", ")} (students without a year level are excluded)`
    : "All";
  return [`Sponsor: ${sponsors}`, `Academic Year: ${year}`, `Year Level: ${levels}`, ...extra];
};

const CURRENT_VALUES_NOTE = "Year Level and GWA (SHS and College) are the students' current values.";

const generatedBy = async (ctx: ReportContext): Promise<string> => {
  const user: any = await findUserNameRepo(prisma, uuidToBinary(ctx.userId)).catch(() => null);
  const name = [user?.first_name, user?.last_name].filter(Boolean).join(" ");
  return name || user?.email || ctx.email;
};

const groupLabel = (sponsorship: any) =>
  `${sponsorship?.name ?? "—"} · Batch ${sponsorship?.batch_number ?? "—"}`;

const ensureExportSize = (count: number) => {
  if (count > MAX_EXPORT_ROWS) throw new Error(VALIDATION_MESSAGES.REPORT_TOO_MANY_ROWS);
};

const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// Builds the export file and logs who exported what.
const exportFile = async (
  ctx: ReportContext,
  report: string,
  f: ReportFilters,
  table: ReportTable,
  filenameBase: string,
  extraLog: Record<string, any> = {},
): Promise<ReportResult> => {
  const buffer = f.format === "pdf" ? await renderReportPdf(table) : await renderReportXlsx(table);
  console.log(
    "[report-export]",
    JSON.stringify({
      userId: ctx.userId,
      email: ctx.email,
      report,
      format: f.format,
      rows: table.rows.length,
      filters: {
        sponsorshipIds: f.sponsorshipIds,
        academicYear: f.academicYear,
        semester: f.semester,
        yearLevels: f.yearLevels,
        ...extraLog,
      },
    }),
  );
  return {
    kind: "file",
    buffer,
    contentType: CONTENT_TYPES[f.format],
    filename: `${filenameBase}-${manilaToday()}.${f.format}`,
  };
};

const columnsJson = (columns: ReportColumn[]) => columns.map((c) => ({ key: c.key, label: c.label, type: c.type ?? "text" }));

// ---------------------------------------------------------------------------
// Grantee-based reports
// ---------------------------------------------------------------------------

const TYPE_STATUSES: Record<GranteeType, APPLICATION_STATUS[]> = {
  all: GRANTEE_STATUSES,
  active: [APPLICATION_STATUS.AWARDED],
  delisted: [APPLICATION_STATUS.DELISTED],
  graduated: [APPLICATION_STATUS.GRADUATED],
};

const TYPE_TITLE: Record<GranteeType, string> = {
  all: "List of Grantees",
  active: "Active Grantees",
  delisted: "Delisted Grantees",
  graduated: "Graduated Grantees",
};

const granteeScope = async (ctx: ReportContext, f: ReportFilters, type: GranteeType) => {
  const [{ where: sponsorshipWhere, selected }, range] = await Promise.all([
    sponsorshipScope(ctx, f.sponsorshipIds),
    termRange(f),
  ]);
  const where: any = {
    record_status: true,
    application_status: { in: TYPE_STATUSES[type] },
    sponsorship: { ...sponsorshipWhere, ...overlap(range) },
  };
  if (f.yearLevels.length) {
    where.student = { college_year_level: { in: f.yearLevels } };
  }
  return { where, selected };
};

// Group counts (sponsorship + batch) for the JSON preview, which only holds one
// page of rows.
const groupCounts = async (where: any) => {
  const counts: any[] = await countGranteesBySponsorshipRepo(prisma, where);
  if (!counts.length) return [];
  const sponsorships: any[] = await findSponsorshipsByIdRepo(
    prisma,
    counts.map((c) => c.sponsorship_id),
  );
  const byId = new Map(sponsorships.map((s) => [binaryToUuid(s.id), s]));
  return counts
    .map((c) => {
      const s = byId.get(binaryToUuid(c.sponsorship_id));
      return { name: s?.name ?? "", batch: s?.batch_number ?? 0, count: c._count._all };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.batch - b.batch)
    .map((g) => ({ label: groupLabel({ name: g.name, batch_number: g.batch }), count: g.count }));
};

const groupsFromRows = (rows: { group?: string }[]) => {
  const counts = new Map<string, number>();
  for (const r of rows) if (r.group !== undefined) counts.set(r.group, (counts.get(r.group) ?? 0) + 1);
  return [...counts].map(([label, count]) => ({ label, count }));
};

const granteeColumns = (type: GranteeType): ReportColumn[] => {
  const columns: ReportColumn[] = [
    NAME_COLUMN,
    { key: "sex", label: "Sex", weight: 0.6 },
    { key: "course", label: "Course", weight: 2 },
    { key: "yearLevel", label: "Year Level", type: "number", weight: 0.6 },
    { key: "batch", label: "Batch No.", type: "number", weight: 0.6 },
    { key: "sponsor", label: "Sponsor", weight: 1.8 },
  ];
  if (type === "all") columns.push({ key: "status", label: "Status", weight: 0.8 });
  if (type === "delisted") {
    columns.push({ key: "statusRemarks", label: "Remarks", weight: 2.4 });
    columns.push({ key: "statusDate", label: "Delisted On", type: "date", weight: 0.9 });
  }
  if (type === "graduated") columns.push({ key: "statusDate", label: "Graduation Date", type: "date", weight: 1 });
  return columns;
};

const toGranteeReportRow = (row: any) => ({
  applicationId: binaryToUuid(row.id),
  studentId: row.student?.id ? binaryToUuid(row.student.id) : null,
  name: granteeName(row.student),
  sex: row.student?.sex ?? null,
  course: row.student?.college_program_name ?? null,
  yearLevel: row.student?.college_year_level ?? null,
  batch: row.sponsorship?.batch_number ?? null,
  sponsor: row.sponsorship?.name ?? null,
  status: GRANTEE_STATUS_LABEL[row.application_status] ?? row.application_status,
  statusRemarks: row.status_remarks ?? null,
  statusDate: toManilaDateString(row.status_changed_at),
  group: groupLabel(row.sponsorship),
});

export const getGranteeReport = async (
  authHeader: string,
  f: ReportFilters,
  type: GranteeType,
): Promise<ReportResult> => {
  const ctx = await getContext(authHeader);
  const { where, selected } = await granteeScope(ctx, f, type);
  const columns = granteeColumns(type);
  const lines = filterLines(f, selected, [CURRENT_VALUES_NOTE]);

  if (f.format === "json") {
    const [totalCount, data, groups] = await Promise.all([
      countGranteesRepo(prisma, where),
      findGranteesRepo(prisma, where, f.offset, f.limit),
      groupCounts(where),
    ]);
    return {
      kind: "json",
      data: {
        title: TYPE_TITLE[type],
        filters: lines,
        columns: columnsJson(columns),
        // `group` only drives PDF group header rows; keep it out of the API.
        rows: data.map(toGranteeReportRow).map(({ group, ...row }) => row),
        groups,
        totalCount,
        offset: f.offset,
        limit: f.limit,
      },
    };
  }

  ensureExportSize(await countGranteesRepo(prisma, where));
  const rows = (await findGranteesRepo(prisma, where)).map(toGranteeReportRow);
  const table: ReportTable = {
    title: TYPE_TITLE[type],
    filterLines: lines,
    generatedBy: await generatedBy(ctx),
    generatedAt: new Date(),
    columns,
    rows,
    groups: groupsFromRows(rows),
  };
  return exportFile(ctx, `grantees-${type}`, f, table, `grantees-${type}`);
};

// ---------------------------------------------------------------------------
// Ad hoc report
// ---------------------------------------------------------------------------

export const getAdhocFields = async (authHeader: string) => {
  const ctx = await getContext(authHeader);
  return {
    fixedColumns: [NAME_COLUMN, ...GRANT_COLUMNS].map((c) => ({ key: c.key, label: c.label })),
    fields: fieldsForRole(ctx.isSponsor).map((f) => ({ key: f.key, label: f.label, group: f.group })),
    maxPdfColumns: MAX_PDF_COLUMNS,
  };
};

// Fixed columns can be sorted on too.
const FIXED_SORT_GETTERS: Record<string, (row: any) => any> = {
  name: (r) => granteeName(r.student),
  ...Object.fromEntries(GRANT_COLUMNS.map((c) => [c.key, c.get])),
};

const compareValues = (a: any, b: any): number => {
  const aNull = a === null || a === undefined || a === "";
  const bNull = b === null || b === undefined || b === "";
  if (aNull || bNull) return aNull === bNull ? 0 : aNull ? 1 : -1; // nulls last
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
};

export const getAdhocReport = async (authHeader: string, req: AdhocRequest): Promise<ReportResult> => {
  const ctx = await getContext(authHeader);

  // Resolve fields strictly against the catalogue for the caller's role.
  if (!req.fields.length) throw new Error(VALIDATION_MESSAGES.REPORT_FIELDS_REQUIRED);
  const keys = [...new Set(req.fields)];
  const fields = keys.map((key) => {
    const field = ADHOC_FIELD_MAP.get(key);
    if (!field) throw new Error(`${VALIDATION_MESSAGES.REPORT_FIELD_UNKNOWN}: ${key}`);
    if (ctx.isSponsor && !field.sponsorVisible) {
      throw new Error(`${VALIDATION_MESSAGES.REPORT_FIELD_FORBIDDEN}: ${key}`);
    }
    return field;
  });

  let sortGetter: ((row: any) => any) | null = null;
  let sortDesc = false;
  if (req.sort) {
    const [key, dir] = req.sort.split(":");
    const field = ADHOC_FIELD_MAP.get(key);
    sortGetter = FIXED_SORT_GETTERS[key] ?? (field && (!ctx.isSponsor || field.sponsorVisible) ? field.get : null);
    if (!sortGetter || !["asc", "desc"].includes(dir)) throw new Error(VALIDATION_MESSAGES.REPORT_SORT_INVALID);
    sortDesc = dir === "desc";
  }

  const columns: ReportColumn[] = [
    NAME_COLUMN,
    ...GRANT_COLUMNS.map(({ get, ...c }) => c),
    ...fields.map((f) => ({ key: f.key, label: fieldHeader(f), type: f.type, weight: f.weight })),
  ];
  if (req.format === "pdf" && columns.length > MAX_PDF_COLUMNS) {
    throw new Error(VALIDATION_MESSAGES.REPORT_PDF_TOO_MANY_COLUMNS);
  }

  const { where, selected } = await granteeScope(ctx, req, req.type);
  const typeLabel = { all: "All Grantees", active: "Active", delisted: "Delisted", graduated: "Graduated" }[req.type];
  const lines = filterLines(req, selected, [`Grantees: ${typeLabel}`, CURRENT_VALUES_NOTE]);

  const toRow = (row: any) => {
    const out: Record<string, any> = {
      applicationId: binaryToUuid(row.id),
      studentId: row.student?.id ? binaryToUuid(row.student.id) : null,
      name: granteeName(row.student),
    };
    for (const c of GRANT_COLUMNS) out[c.key] = c.get(row);
    for (const f of fields) out[f.key] = f.get(row);
    return out;
  };

  const totalCount = await countGranteesRepo(prisma, where);

  // Database order and paging, unless a custom sort needs every row in memory.
  let records: any[];
  if (req.format === "json" && !sortGetter) {
    records = await findGranteesRepo(prisma, where, req.offset, req.limit);
  } else {
    ensureExportSize(totalCount);
    records = await findGranteesRepo(prisma, where);
    if (sortGetter) {
      const get = sortGetter;
      records = records
        .map((r, i) => ({ r, i, v: get(r) }))
        .sort((a, b) => {
          const c = compareValues(a.v, b.v);
          // Nulls stay last whichever direction is asked for.
          const bothPresent = a.v !== null && a.v !== undefined && a.v !== "" && b.v !== null && b.v !== undefined && b.v !== "";
          return (bothPresent && sortDesc ? -c : c) || a.i - b.i;
        })
        .map((x) => x.r);
    }
    if (req.format === "json") records = records.slice(req.offset, req.offset + req.limit);
  }
  const rows = records.map(toRow);

  if (req.format === "json") {
    return {
      kind: "json",
      data: {
        title: "Ad Hoc Report",
        filters: lines,
        columns: columnsJson(columns),
        rows,
        totalCount,
        offset: req.offset,
        limit: req.limit,
      },
    };
  }

  const table: ReportTable = {
    title: "Ad Hoc Report",
    filterLines: lines,
    generatedBy: await generatedBy(ctx),
    generatedAt: new Date(),
    columns,
    rows,
    pageSize: "LEGAL",
  };
  return exportFile(ctx, "adhoc", req, table, "adhoc-report", { type: req.type, fields: keys, sort: req.sort });
};

// ---------------------------------------------------------------------------
// Available Sponsors
// ---------------------------------------------------------------------------

const SPONSOR_COLUMNS: ReportColumn[] = [
  { key: "name", label: "Sponsorship Name", weight: 2.2 },
  { key: "batch", label: "Batch No.", type: "number", weight: 0.6 },
  { key: "academicYear", label: "Academic Year", weight: 0.9 },
  { key: "semester", label: "Semester", weight: 0.9 },
  { key: "duration", label: "Duration", weight: 1.6 },
  { key: "slots", label: "Slots", type: "number", weight: 0.6 },
  { key: "limit", label: "Award Limit", type: "number", weight: 0.7 },
  { key: "awarded", label: "Awarded", type: "number", weight: 0.7 },
  { key: "remaining", label: "Remaining", type: "number", weight: 0.7 },
  { key: "fundAllocation", label: "Fund Allocation", type: "money", weight: 1.1 },
  { key: "allowancePerStudent", label: "Allowance per Student", type: "money", weight: 1.1 },
  { key: "availability", label: "Availability", weight: 0.8 },
];

const decimal = (value: any): number | null =>
  value === null || value === undefined ? null : Number(value.toString());

export const getSponsorsReport = async (
  authHeader: string,
  f: ReportFilters,
  availability: "available" | "full" | null,
): Promise<ReportResult> => {
  const ctx = await getContext(authHeader);
  const [{ where: sponsorshipWhere, selected }, range] = await Promise.all([
    sponsorshipScope(ctx, f.sponsorshipIds),
    termRange(f),
  ]);

  const sponsorships: any[] = await findSponsorshipsRepo(prisma, { ...sponsorshipWhere, ...overlap(range) });
  const counts: any[] = sponsorships.length
    ? await countAwardedBySponsorshipRepo(prisma, sponsorships.map((s) => s.id))
    : [];
  const awardedById = new Map(counts.map((c) => [binaryToUuid(c.sponsorship_id), c._count._all]));

  let rows = sponsorships.map((s) => {
    const awarded = awardedById.get(binaryToUuid(s.id)) ?? 0;
    // `limit` caps awards; `slot` only caps applicants in the application list.
    const remaining = Math.max((s.limit ?? 0) - awarded, 0);
    return {
      sponsorshipId: binaryToUuid(s.id),
      name: s.name,
      batch: s.batch_number,
      academicYear: academicYearLabel(s.academicYear),
      semester: semesterLabel(s.academicYear?.school_term),
      duration: `${toManilaDateString(s.duration_from) ?? "—"} to ${toManilaDateString(s.duration_to) ?? "—"}`,
      slots: s.slot,
      limit: s.limit,
      awarded,
      remaining,
      fundAllocation: decimal(s.fund_allocation),
      allowancePerStudent: decimal(s.allowance_per_student),
      availability: remaining > 0 ? "Available" : "Full",
      _yearStart: s.academicYear?.academic_year_start ?? 0,
      _term: s.academicYear?.school_term ?? 0,
    };
  });

  if (availability) {
    rows = rows.filter((r) => r.availability.toLowerCase() === availability);
  }
  // Newest academic year first, then name and batch.
  rows.sort(
    (a, b) =>
      b._yearStart - a._yearStart || b._term - a._term || a.name.localeCompare(b.name) || a.batch - b.batch,
  );
  const clean = rows.map(({ _yearStart, _term, ...r }) => r);

  const lines = filterLines(f, selected, [
    `Availability: ${availability ? (availability === "available" ? "Available" : "Full") : "All"}`,
  ]).filter((l) => !l.startsWith("Year Level"));

  if (f.format === "json") {
    return {
      kind: "json",
      data: {
        title: "Available Sponsors",
        filters: lines,
        columns: columnsJson(SPONSOR_COLUMNS),
        rows: clean.slice(f.offset, f.offset + f.limit),
        totalCount: clean.length,
        offset: f.offset,
        limit: f.limit,
      },
    };
  }

  ensureExportSize(clean.length);
  const table: ReportTable = {
    title: "Available Sponsors",
    filterLines: lines,
    generatedBy: await generatedBy(ctx),
    generatedAt: new Date(),
    columns: SPONSOR_COLUMNS,
    rows: clean,
  };
  return exportFile(ctx, "sponsors", f, table, "available-sponsors", { availability });
};

// ---------------------------------------------------------------------------
// Finalized ranking (AHP + TOPSIS snapshot)
// ---------------------------------------------------------------------------

const round = (value: number | null | undefined, digits = 4) =>
  value === null || value === undefined ? null : Number(value.toFixed(digits));

/**
 * The active finalized ranking of one sponsorship as PDF or XLSX: rank, applicant, each
 * criterion's raw value, S+, S- and the closeness score, with the AHP weights and CR in the
 * header. XLSX also carries each criterion's weighted normalized value.
 */
export const getRankingReport = async (
  authHeader: string,
  sponsorshipId: string,
  format: "pdf" | "xlsx",
): Promise<ReportResult> => {
  const ctx = await getContext(authHeader);
  const ranking = await getFinalizedRanking(sponsorshipId);
  if (!ranking) throw new Error(VALIDATION_MESSAGES.RANKING_REPORT_NOT_FINALIZED);
  const [sponsorship] = await findSponsorshipsByIdRepo(prisma, [uuidToBinary(sponsorshipId)]);

  const criterionColumns = ranking.criteria.flatMap((c, i) => {
    const raw = { key: `c${i}_raw`, label: c.label || c.name, type: "number" as const, weight: 0.9 };
    const weighted = { key: `c${i}_weighted`, label: `${c.label || c.name} (weighted)`, type: "number" as const, weight: 0.9 };
    return format === "xlsx" ? [raw, weighted] : [raw];
  });
  const columns = [
    { key: "rank", label: "Rank", type: "number" as const, weight: 0.5 },
    { key: "name", label: "Applicant", weight: 2 },
    { key: "appId", label: "Application No.", weight: 1.2 },
    ...criterionColumns,
    { key: "sPlus", label: "S+", type: "number" as const, weight: 0.8 },
    { key: "sMinus", label: "S-", type: "number" as const, weight: 0.8 },
    { key: "score", label: "Score (Ci)", type: "number" as const, weight: 0.9 },
  ];

  const rows = ranking.results.map((r) => {
    const row: Record<string, any> = {
      rank: r.rank, name: r.name, appId: r.appId,
      sPlus: round(r.sPlus), sMinus: round(r.sMinus), score: round(r.score),
    };
    ranking.criteria.forEach((c, i) => {
      row[`c${i}_raw`] = r.breakdown?.[c.name]?.raw ?? null;
      row[`c${i}_weighted`] = round(r.breakdown?.[c.name]?.weighted);
    });
    return row;
  });

  const weightLine = ranking.criteria
    .map((c) => `${c.label || c.name} ${round(c.weight, 3)} (${c.preference === "MIN" ? "lower is better" : "higher is better"})`)
    .join("; ");
  const table: ReportTable = {
    title: "Ranking Results",
    filterLines: [
      `Sponsorship: ${sponsorship ? `${sponsorship.name} · Batch ${sponsorship.batch_number}` : sponsorshipId}`,
      `Finalized: ${toManilaDateString(new Date(ranking.finalizedAt))}`,
      `Consistency ratio (CR): ${round(ranking.consistency.cr, 3)} (consistent when 0.10 or less)`,
      `AHP weights: ${weightLine}`,
    ],
    generatedBy: await generatedBy(ctx),
    generatedAt: new Date(),
    columns,
    rows,
    pageSize: columns.length > 9 ? "LEGAL" : "A4",
  };
  const filters: ReportFilters = {
    sponsorshipIds: [sponsorshipId], academicYear: null, semester: null, yearLevels: [], format, offset: 0, limit: rows.length,
  };
  return exportFile(ctx, "ranking", filters, table, "ranking-results", { rankingResultId: ranking.id });
};
