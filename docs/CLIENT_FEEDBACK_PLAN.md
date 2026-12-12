# Client Feedback — Solution Plan

Source: `comments-THESIS.docx` (client review, 2026-12-11). 14 comments + 5 screenshots.
Decisions below were settled in a grilling session on 2026-12-12.

> **Caveat:** the local `effinance-front` checkout is stale (no DTS / Finas Tracking screens, git
> ownership error). Frontend root causes marked **(FE, re-verify)** were traced in that old copy
> and must be re-confirmed against the current frontend before fixing.

---

## Summary

| # | Theme | Client comment | Root cause | Decision | Size |
|---|-------|----------------|-----------|----------|------|
| A1 | Announcements | Students in the targeted municipality can't see announcements | Student page calls `GET /announcements?mine=true` → filters `created_by = student` → always empty **(FE, re-verify)**. Backend never derives the student's municipality. | Backend resolves the student's **permanent OR current** citymun; match if either is targeted or announcement has no targets | M |
| A2 | Announcements | Separate announcements with spacing | FE styling | Card per announcement with gap | S |
| A3 | Announcements | "Apply Now" button, login required | Not built | Button on announcements with a `sponsorship_id`; login redirect back to the grant | S |
| A4 | Announcements | Attached photo not reflected | `getAllAnnouncementData` doesn't select `files` | Return `files`; first image = thumbnail | S |
| A5 | Announcements | "ALL status is possible to choose" | Sponsorship dropdown lists every sponsorship regardless of status | Only **open + within application period** sponsorships; `status` becomes an enum | M |
| B  | Document forms | Files should be viewable & downloadable | `resource` download exists but is auth-only; page is public | Public list / view / download endpoints | S |
| C1 | Student data | SHS GWA is 75–100, not 1.50 | Single `gwa` column validated 1–5; it's also a TOPSIS criterion | Split into `shs_gwa` (75–100) and `college_gwa` (1.0–5.0) | M |
| C2 | Student data | Error adding siblings | **Suspected:** validator makes all sibling fields optional, DB columns are NOT NULL; status must match enum. **Need exact error to confirm.** | Required-when-present validation, derive age, readable errors | S |
| C3 | Student data | Checkbox: allow students with an existing scholarship | Not built | `sponsorship.allow_existing_scholarship`; internal AWARDED check + student declaration | M |
| D1 | Grants | New student sees no available grants | New student has no `college_school_id` → school-scoped sponsorships hidden; no status/date filter | Show all open grants; ineligible ones **disabled with reason** | M |
| D2 | Grants | Add BATCH field to every scholarship | `sponsorship.batch_number` exists but is invisible in UI | Keep one row per batch; surface it everywhere; unique (name, batch) | S |
| E1 | Ranking | How to check criteria consistency (CR ≤ 0.10) | No CR computed anywhere | Compute CR; **block** save and ranking when CR > 0.10 | M |
| E2 | Ranking | No score/rank table per criterion per batch | `topsis()` returns only raw values + final score | Detailed breakdown + **frozen snapshot** on "Finalize ranking" | L |
| F  | DTS | "Create DTS Proper (dropdown)" | DTS setups scattered in sidebar | Top-level **DTS** sidebar group (FE only) | S |

---

## Decisions and design

### A1 — Announcement visibility by municipality
- `GET /announcements` for role `student`: ignore client `mine`/`cityMunId`; load the student by
  `userId` from the JWT and build the filter:
  ```
  locations: none
  OR locations.some.citymun_id IN [permanent_citymun_id, current_citymun_id] (non-null only)
  ```
- Coordinator/admin behaviour unchanged (`mine` still works for them).
- FE: drop `mine: true` from the student announcements page.
- Tests: student with only permanent citymun sees targeted announcement; student in another
  citymun doesn't; untargeted announcement visible to all; `mine=true` from a student is ignored.

### A3 / A4 / A2 — Announcement presentation
- Backend: add `files { id, file_name, path, mime_type }` and `sponsorship { id, name, batch_number }`
  to the list `select` in `announcement/repository.ts` (`getAllAnnouncementData`).
- FE: card layout with spacing; thumbnail from first image file; **Apply Now** if
  `sponsorship_id` → logged out: `/login?redirect=/sponsorship-list/<id>`; logged in: grant page
  (eligibility rules of D1/C3 apply there).
- Validate `redirect` is a relative internal path (no open redirect).

### A5 — Open sponsorships only + status enum
- New Prisma enum `sponsorship_status { DRAFT OPEN CLOSED COMPLETED }`; migrate existing free-text
  values (map unknowns → `CLOSED`, list them in the migration log first).
- Shared helper `openSponsorshipWhere(now)` = `status: OPEN, duration_to >= now, record_status: true`.
  Reused by A5, D1 and the public grants list.
- `GET /sponsorships/coordinator?openOnly=true` for the announcement form dropdown.
- Announcement create/update validation rejects a `sponsorshipId` that isn't open.
  Existing announcements on now-closed sponsorships are left alone.

### B — Document forms view/download
- `public/controller.ts`: `GET /public/resources`, `GET /public/resources/:id/view`
  (`Content-Disposition: inline`), `GET /public/resources/:id/download` (`attachment`,
  increments `download_count`).
- Serve only from the `uploads/` root (resolve + prefix check against path traversal).
- FE: replace "Printable PDF" badge with **View** / **Download** buttons.

### C1 — Split GWA
- Migration: rename `students.gwa` → `college_gwa`; add `shs_gwa Float?`.
- Validation: `shs_gwa` 75–100 (decimals allowed), `college_gwa` 1.0–5.0. Messages in `utils/constant.ts`.
- Ranking: replace `ColumnEnum.GWA` with `SHS_GWA` (preference **MAX**) and `COLLEGE_GWA`
  (preference **MIN**); criterion setup sets preference automatically and doesn't let the user flip it.
  Update `criterionSeeder.ts`, `utils/ranking.ts` criteria names, existing `criterionRequiredColumn`
  rows (`gwa` → `college_gwa`).
- Update monitoring (`monitoring/service.ts`), report fields (`report/fields.ts`), converters,
  `scripts/fill-students.ts`.
- FE: SHS GWA field in Senior High section, College GWA in College section.

### C2 — Siblings
- **First:** get the exact error message/screenshot from the client and reproduce.
- Validation: when a sibling row exists, `name`, `birthdate`, `status` (isIn enum),
  `livingWithParents`, `ownHouse` are required; drop `checkFalsy` on booleans (it treats `false` as missing).
- Compute `sibling_age` from `birthdate` server-side; ignore client `age`.
- `updateSiblingsRepo` must rethrow, not swallow; surface a readable message.

### C3 — Existing-scholarship rule
- `sponsorship.allow_existing_scholarship Boolean @default(true)` — set by coordinator on the
  sponsorship form (sponsors get no edit rights).
- Student profile: `has_external_scholarship Boolean?`, `external_scholarship_name String?`.
  Must be answered before applying.
- A student "has an existing scholarship" if: any `sponsorshipApplication` with
  `application_status = AWARDED` in another sponsorship, **or** `has_external_scholarship = true`.
- Enforced in `POST /sponsorships/student` and reflected in D1's eligibility reasons.

### D1 — Available grants with eligibility
- `GET /sponsorships/student/available/:studentId` returns **all open sponsorships**
  (`openSponsorshipWhere`), each with:
  ```json
  { "eligible": false, "ineligibleReasons": ["SCHOOL_MISMATCH", "PROFILE_INCOMPLETE", "HAS_EXISTING_SCHOLARSHIP", "ALREADY_APPLIED"] }
  ```
  Reason codes map to messages in `utils/constant.ts`.
- One `evaluateEligibility(student, sponsorship)` function used by both the list and the apply
  endpoint — the server is the source of truth.
- FE: disabled card + reason text; "Complete your profile" link where relevant.

### D2 — Batches
- Keep "one sponsorship row = one batch". No new table.
- Add `@@unique([name, batch_number])` (check for duplicates before migrating).
- Display as `"<name> — Batch <n>"`; add `batch_number` filter to coordinator list, student
  grants, announcements, reports.

### E1 — AHP consistency ratio
- `utils/ranking.ts`: `calculateConsistency(matrix) → { lambdaMax, ci, cr, worstPair }`
  with Saaty RI table (n=1..10: 0, 0, 0.58, 0.90, 1.12, 1.24, 1.32, 1.41, 1.45, 1.49).
  `worstPair` = pair whose `a_ij` deviates most from `w_i / w_j`.
- `PUT /sponsorships/update-criterion/:id`: reject when `n ≥ 3 && cr > 0.10`, return
  `{ cr, worstPair }` in the error.
- Criteria GET returns `cr`; `GET /rank-student/:id` rejects inconsistent matrices (protects legacy data).
- Unit tests with known matrices (consistent, borderline, inconsistent).

### E2 — Ranking results + frozen snapshot
- Extend `topsis()` output per applicant: `rank`, per-criterion `{ raw, normalized, weighted }`,
  `sPlus`, `sMinus`, `score` (Cᵢ). Response header: `{ weights[], cr, criteriaOrder[] }`.
- New models:
  ```
  rankingResult      { id, sponsorship_id, weights Json, cr, criteria Json, finalized_at, finalized_by }
  rankingResultEntry { id, ranking_result_id, application_id, rank, score, s_plus, s_minus, breakdown Json }
  ```
- `GET /rank-student/:id` = live preview. `POST /rank-student/:id/finalize` = save snapshot
  (transaction; one active snapshot per sponsorship; re-finalize keeps history).
- Moving applicants beyond `RANKING_SELECTION` requires a finalized snapshot.
- `GET /rank-student/:id/result` returns the snapshot; add to reports module for Excel/PDF export.

### F — DTS sidebar group
- FE only: top-level **DTS** dropdown → Tracks, Process Type, Purpose, Destination.
  Respect existing role/module permissions.

---

## Build order

1. **Quick wins (visible to client):** A1, A4, A2, A3, B, C2 (after error confirmed), F.
2. **Shared foundation:** sponsorship status enum + `openSponsorshipWhere` (A5) → D2 batch display.
3. **Eligibility:** C3 fields → D1 eligibility evaluator + apply enforcement.
4. **Data model:** C1 GWA split (touches ranking, monitoring, reports).
5. **Ranking:** E1 consistency → E2 breakdown + snapshot + report export.

Each step: tests first (Jest + supertest, `__mockPrisma`), migration, backend, then FE.

## Open items
- C2: exact sibling error message from the client.
- A5: list of current free-text `sponsorship.status` values in prod data, to map into the enum.
- D2: confirm no duplicate (name, batch_number) rows before adding the unique constraint.
- Re-verify all **(FE, re-verify)** findings against the current frontend repo.
