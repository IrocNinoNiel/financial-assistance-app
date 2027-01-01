# Reports Module — Spec

Source: `MOCK-UP-FOR-REPORTS.docx` (client mock-up), refined in a design review on 2026-12-02.
The two screenshots in the mock-up come from another school's registrar system. They show the
expected look (filter panel + format picker, checklist of fields), not fields this system stores.

## 1. Scope

| Report | Endpoint | Formats |
|---|---|---|
| Available Sponsors | `GET /api/v1/reports/sponsors` | JSON, PDF, XLSX |
| Grantee lists (All / Active / Delisted / Graduated) | `GET /api/v1/reports/grantees?type=…` | JSON, PDF, XLSX |
| Ad hoc field catalogue | `GET /api/v1/reports/adhoc/fields` | JSON |
| Ad hoc report | `POST /api/v1/reports/adhoc` | JSON, PDF, XLSX |

Out of scope: per-semester enrollment snapshots, sibling/file data in ad hoc reports, a
persisted export audit table, PDF letterhead/logo, CSV.

## 2. Terms

- **Sponsor** in every report means the **sponsorship (grant program) name**, not the sponsor user.
- **Grantee** = a `sponsorshipApplication` with `application_status` in `AWARDED`, `DELISTED`,
  `GRADUATED`. `AWARDED` is shown as **Active**.
- **Semester** labels: `1` → 1st Semester, `2` → 2nd Semester, `3` → Summer.

## 3. Access

| Role | Access |
|---|---|
| System admin, Financial assistance coordinator | All reports, all sponsorships, all fields |
| Sponsor | All reports, **only their own sponsorships**; sensitive ad hoc fields hidden (§7) |
| Student, office roles (Budget, Mayor's, Treasurer's, Cashier, Accounting, DTS Officer) | None: `400` with `errorMessage: "FORBIDDEN"`, the same as other role-restricted routes |

A sponsor who passes a sponsorship ID they do not own gets `400` with
`REPORT_SPONSORSHIP_FORBIDDEN`. A top-level **Reports** menu module (sorter 8) is seeded in
`modulePermissionSeed.ts`.

## 4. Shared filters

| Filter | Query (GET) | Body (ad hoc POST) | Rule |
|---|---|---|---|
| Sponsorships | `sponsorship_ids=uuid,uuid` | `sponsorshipIds: string[]` | Multi-select |
| Academic year | `academic_year=2026-2027` | `academicYear` | `YYYY-YYYY`, end = start + 1 |
| Semester | `semester=1` | `semester` | 1–3; requires academic year |
| Year level | `year_levels=1,2` | `yearLevels: number[]` | 1–5; students with no year level are excluded when set |
| Format | `format=json\|pdf\|xlsx` | `format` | Default `json` |
| Paging (JSON only) | `offset`, `limit` | `offset`, `limit` (query) | Default 0 / 50 |

**Term coverage rule ("covered during").** When an academic year (and optionally semester) is
chosen, the backend finds the matching `academicYear` rows and takes the range
`min(date_from)`–`max(date_to)`. A grantee is included when their sponsorship's
`duration_from`–`duration_to` overlaps that range. Year only = all terms of that year. Neither =
no date filter. An academic year/semester with no matching rows is a `400`.

The Available Sponsors report uses the same overlap rule on the sponsorship's own duration.

**Known limitation:** Year Level and GWA are the student's **current** values, not the values
at the time of the chosen term. The report header does not claim otherwise.

## 5. Available Sponsors

All sponsorships (`record_status = true`) matching the filters, plus `availability=available|full`.

Columns: Sponsorship Name, Batch No., Academic Year, Semester, Duration (from–to), Slots
(`sponsorship.slot`, the cap on applicants in the application list), Award Limit
(`sponsorship.limit`), Awarded (count of grantees: AWARDED + DELISTED + GRADUATED), Remaining
(`max(limit − awarded, 0)`), Fund Allocation, Allowance per Student, Availability
(`Available` when Remaining > 0, otherwise `Full`).

Sorted by academic year (desc), sponsorship name, batch.

## 6. Grantee lists

`type=all|active|delisted|graduated` (default `all`).

| Column | Source | Lists |
|---|---|---|
| Name of Grantee | `Last, First Middle Ext` | all |
| Sex | `student.sex` | all |
| Course | `student.college_program_name` | all |
| Year Level | `student.college_year_level` | all |
| Batch No. | `sponsorship.batch_number` | all |
| Sponsor | `sponsorship.name` | all |
| Status | Active / Delisted / Graduated | `all` only |
| Remarks (delisting) | `status_remarks` | `delisted` |
| Delisted On | `status_changed_at` | `delisted` |
| Graduation Date | `status_changed_at` | `graduated` |

**Order and grouping:** sponsorship name → batch → last name → first name.
- PDF: a group header row per sponsorship + batch, with that group's count.
- XLSX: flat rows in the same order (no merged cells), plus a **Summary** sheet with counts per
  sponsorship + batch.
- JSON: flat rows in the same order, plus `groups` (counts per sponsorship + batch) and `totalCount`.

No sex breakdown.

## 7. Ad hoc report

`GET /reports/adhoc/fields` returns the catalogue **filtered to the caller's role**:
`[{ key, label, group }]`, in display order.

`POST /reports/adhoc` body:

```json
{
  "fields": ["sex", "course", "gwa"],
  "type": "all",
  "sponsorshipIds": [],
  "academicYear": "2026-2027",
  "semester": 1,
  "yearLevels": [3, 4],
  "sort": "gwa:asc",
  "format": "json"
}
```

- `fields` is required and non-empty. **Name is always the first column** and is not selectable.
- Grant columns (Sponsorship, Batch, Academic Year, Semester, Award No., Status) are always included after Name.
- Unknown keys → `400 REPORT_FIELD_UNKNOWN`. A key the caller's role cannot see →
  `400 REPORT_FIELD_FORBIDDEN`. Duplicate keys are ignored.
- `sort` is optional, `<fieldKey>:asc|desc`. Unknown keys and keys the caller can't see are
  rejected. Default order matches §6.
- **PDF column limit:** 12 columns in total, counting Name and the grant columns. More → `400 REPORT_PDF_TOO_MANY_COLUMNS` (use XLSX).

### Field catalogue

The catalogue lives in `report/fields.ts`. Each entry has `key`, `label`, `group`, `sponsorVisible` and a value getter.
Address IDs are resolved to names through the region, province, city/municipality and barangay relations.

| Group | Fields | Sponsor visible |
|---|---|---|
| Personal | Last/First/Middle Name, Extension, Sex, Birthdate, Age, Place of Birth, Height, Weight, Email, Mobile | Sex only, plus the name parts |
| Special Categories | Solo Parent, Child of Solo Parent, Indigenous People, Indigenous Group, SPED, PWD | No |
| Permanent Address | Street, Barangay, City/Municipality, Province, Region, Zip Code | No |
| Current Address | Same fields as Permanent Address | No |
| Education | College School, Course, Year Level, GWA, College Award/Honor, College Organization, G12 School, G12 Strand, G12 Program, G12 Award/Honor, G12 Year Graduated | Yes |
| Father / Mother / Guardian | Name, Occupation, Income, Mobile | No |
| Family | Number of Siblings, Combined Family Income | No |
| Emergency Contact | Name, Number, Relationship | No |
| Lifecycle | Status Remarks, Status Date | Yes |

Combined Family Income is the sum of father, mother and guardian income that are present. Age is
calculated from birthdate as of today (Asia/Manila).

## 8. Output

- **JSON** (default): paginated `{ columns, rows, totalCount, groups? , filters }`.
- **PDF**: A4 landscape, or Legal landscape for ad hoc reports. The header shows the title, the filters applied, "Generated by <name> on <date>" and the total
  rows. Footer: page X of Y. Header row repeats on every page.
- **XLSX**: one data sheet (frozen bold header, autofilter) + a Summary sheet for grantee lists.
- Exports (PDF/XLSX) include **all** matching rows, capped at **5,000**. Over the cap →
  `400 REPORT_TOO_MANY_ROWS`.
- Files are built in memory and streamed with `Content-Disposition: attachment`. Nothing is written to `uploads/`.
- Every export is logged to the console with the user, report, filters and row count.

## 9. Changes to existing modules

### Schema (`sponsorshipApplication`)

| Column | Type | Meaning |
|---|---|---|
| `status_changed_at` | `DATETIME(3) NULL` | Effective date of the last DELISTED/GRADUATED change. For GRADUATED, this is the entered graduation date or the change date |
| `status_remarks` | `TEXT NULL` | Remarks given with that change |

The migration fills existing rows as follows:
- DELISTED/GRADUATED rows: `status_changed_at` is set from `updated_at`. This is approximate.
- DELISTED rows: `status_remarks` is set from `remarks`, because delisting used to write there.

### Monitoring status endpoint

`PUT /monitoring/grantees/:applicationId/status` body: `{ status, remarks?, graduationDate? }`.
- `graduationDate` is `YYYY-MM-DD` and allowed only for GRADUATED. It cannot be in the future (Asia/Manila) and cannot be before the sponsorship's `duration_from`.
- `status_changed_at` = `graduationDate`, or now if it was omitted. `status_remarks` = `remarks`.
  The legacy `remarks` column is **no longer written**, which keeps earlier stage notes.
- The monitoring list rows gain `statusDate` and `statusRemarks`.
- Bug fix: the School column read `college_school.name`, but the field is `school_name`, so the column was always empty.

### Validation ranges

- `collegeYearLevel`: 1–5.
- `schoolTerm`: 1–3.
