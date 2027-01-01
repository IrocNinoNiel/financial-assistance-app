# Multi-Matching and Recommendation: Plan

Source: `MULTI-MATCHING AND RECOMMENDATION.docx` and the sample `SNAP-300-150-GRE-BASE-roster.csv`.
Decisions below were settled in a grilling session on 2027-01-02. Status: **backend of all five steps
built** and tested on MySQL 8 (`test/matching.e2e.test.ts`). The frontend is not started.
API: `docs/api/matching/matching_runs_api.yaml` and `docs/api/sponsorship/eligibility-rules_api.yaml`.

> **Caveat:** checked against the backend only. The local `effinance-front` checkout is stale, so
> frontend work must be scoped against the current frontend repo.

## Goal

A coordinator selects two or more sponsorships whose rankings are finalized. The system decides who
gets which one, without exceeding seats or budget and without giving one student two grants. It then
explains each result and suggests what to do next.

---

## Decisions

| Topic | Decision |
|---|---|
| Who enters a run | Only applicants in the active finalized ranking of a selected sponsorship |
| Sponsorships per run | At least 2 (the spec says 3) |
| Method | Priority Greedy only. The method name is stored on the run so others can be added later |
| Award order | By rank: all #1s, then all #2s, and so on. Not by raw TOPSIS score |
| Grants per student | One per run. No stacking in v1 |
| Scholarships held outside the run | Follow the existing `allow_existing_scholarship` setting |
| Seats | `min(limit, floor(fund_allocation / allowance_per_student))` minus seats already used |
| Missing allowance | The run is blocked until it is filled in |
| Ties for the last seat | Lowest family income, then earliest application date |
| Eligibility | Checked before ranking. v1 rules: income, grade, residency, documents uploaded |
| Saving a run | Creates a draft. Students are affected only when a coordinator confirms |
| Overrides | Exclude a student from a grant, with a reason; the draft recalculates |
| Declines | Recorded by the coordinator, with a reason |
| Replacements | The system suggests the next student; the coordinator approves |
| Student view | Own result and reason only, plus a notification |
| One-by-one awards | Blocked while the sponsorship is in a draft or confirmed run |

**Why rank and not score:** a TOPSIS score is relative to its own applicant pool and criteria, so 0.80
in one sponsorship is not equal to 0.80 in another. Either order respects the ranking inside each
sponsorship. The choice only affects which grant a student gets when they could win several.

### Left out of v1

- Stacking and supplemental grants, including the spec's "Award Portfolio" recommendation.
- Constrained Global and Quota-Balanced matching.
- A program rule. `college_program_name` is free text, so it needs a program list and data cleanup.
- A "verified" mark on documents. v1 checks only that the required files were uploaded.
- Student Accept/Decline buttons.

---

## Existing problems to fix first (done in step 1)

1. **The award limit is not enforced.** `checkSponsorshipLimit` (`sponsorship/service.ts`) checks only
   when the request has `appStage = FINAS_PROPER`. Awards are sent as `RANKING_SELECTION` + `RANKED`
   and moved to `FINAS_PROPER` afterwards, so the check is skipped.
2. **Reports calculate remaining seats from `slot`.** `slot` caps applicants in the application list;
   `limit` caps awards. Change `getSponsorsReport` and `docs/REPORTS.md` to use `limit`.
3. **Missing values rank as 0.** An empty college GWA becomes 0. Because a lower college GWA is better,
   a student with no grade gets the best value for that criterion. The same happens to any other "lower
   is better" criterion, such as income. Finalizing must exclude these students with a clear reason.
4. **Award numbers are count + 1.** Two awards made at the same time can get the same number. Use the
   highest existing number + 1, inside the award transaction.

---

## Design

### 1. Eligibility rules

New optional fields on `sponsorship`; empty means no rule:

- `max_family_income` (father + mother + guardian, the same sum as `combinedFamilyIncome` in `utils/utils.ts`)
- `min_shs_gwa` (75-100, higher is better)
- `max_college_gwa` (1.0-5.0, lower is better)
- `sponsorshipCitymun` join table, matched on the **permanent** address
- Documents use the existing `sponsorshipRequirement` rows

The rules run when a ranking is previewed or finalized. Applicants who fail are left out of TOPSIS and
saved with the snapshot, including every failed rule and its actual and required values. Reason codes:
`INCOME_TOO_HIGH`, `GRADE_TOO_LOW`, `RESIDENCY_MISMATCH`, `DOCUMENT_MISSING`, `DATA_MISSING`.

The rules live in `sponsorship/eligibility.ts` (`evaluateRules`). Applying is not blocked by them in v1,
and the grants list does not show them yet. With both grade rules set, the grades a student has are
checked and one blank grade is accepted, because incoming students have no college GWA.

### 2. Data model

```
matchingRun          { id, name, method, status, academic_year_id, created_by, confirmed_by, confirmed_at }
matchingRunGrant     { run_id, sponsorship_id, ranking_result_id, seats, allowance, budget }
matchingResult       { id, run_id, sponsorship_id, student_id, application_id, app_id, student_name, rank, score,
                       outcome, waitlist_position, tie_broken, is_replacement, reasons Json, remarks }
matchingOverride     { id, run_id, sponsorship_id, student_id, reason, created_by, created_at }
rankingResultExclusion { id, ranking_result_id, student_id, app_id, student_name, reasons Json }
```

- Run status: `DRAFT`, `CONFIRMED`, `CLOSED`, `DISCARDED`.
- Outcome: `AWARDED`, `WAITLISTED`, `CONFLICT_SKIPPED`, `INELIGIBLE`, `EXCLUDED`, `DECLINED`.
- Add only `DECLINED` to `application_status`. Waitlisted and skipped applications stay in
  `RANKING_SELECTION`; their outcome lives in `matchingResult`.
- A declined application stays in `FINAS_PROPER` and keeps its award number for the record.

### 3. Matching

A pure function with no database access, in `matching/matcher.ts`:

1. Combine the entries of all selected rankings, without ineligible or excluded pairs.
2. Sort by rank, then lowest income (missing goes last), then highest allowance, then earliest
   application date, then application ID. This gives the same result every time.
3. For each pair: if the student already won a grant, skip it. If a seat is left, award it. Otherwise,
   waitlist it.
4. At the end, change a waitlisted pair to `CONFLICT_SKIPPED` if the student won another grant later.
5. Number each waitlist in order, counting only students without an award.

Allowance only matters when one student has the same rank in two sponsorships. Within a single
sponsorship it is always equal, so income and then date decide.

**Worked example** (Grant A has 2 seats, Grant B has 1):

| Rank | Grant A | Grant B |
|---|---|---|
| 1 | Ana: awarded | Carl: awarded |
| 2 | Ben: awarded | Ana: conflict-skipped (has A) |
| 3 | Carl: conflict-skipped (has B) | Dina: waitlisted #1 |
| 4 | Dina: waitlisted #1 | |

If Ben declines, the suggested replacement in Grant A is Dina, because Carl already holds Grant B.

### 4. Confirming, declining and replacing

- **Confirm** runs in one transaction: lock the selected sponsorships, recalculate, and refuse if the
  result differs from the saved draft. Then make the awards, assign award numbers and mark the run
  confirmed. Send notifications after the transaction succeeds.
- **Decline** requires a reason and an `AWARDED` student. It frees the seat and returns a suggestion.
- **Replace** rechecks seats, budget, the one-grant rule and `allow_existing_scholarship` before awarding.
  Existing awards are never reshuffled.
- While a sponsorship is in a draft or confirmed run, block single awards and re-finalizing its ranking.

### 5. Recommendations

Built from rules, with no machine learning. Text lives in `utils/constant.ts`.

| Type | Shown to | Content |
|---|---|---|
| Alternative scholarships | Student, staff | Other grants in the run where they are waitlisted, and open grants they qualify for but have not applied to. Never an automatic award |
| Near-miss explanation | Student, staff | Each failed rule in plain words; flagged as a near miss when only one rule failed |
| Waitlist replacement | Staff | Next student without a grant, after a decline |
| Staff alerts | Staff | Ties at the last seat, unfilled seats, leftover budget, and overrides made |

Open grants outside the run are suggested to the student only (`GET /matching-runs/me`); staff see the
other grants in the run. Leftover budget only triggers an alert. The system does not create partial grants.

### 6. API

New `matching/` module (`controller.ts`, `service.ts`, `repository.ts`), mounted at `/matching-runs`.
Staff routes allow `system admin` and `financial assistance coordinator`.

| Route | Purpose |
|---|---|
| `GET /matching-runs/candidates` | Sponsorships that can be selected, with a reason when one can't |
| `POST /matching-runs` | Create a draft from a name and sponsorship IDs |
| `GET /matching-runs` and `GET /matching-runs/:id` | List; summary with seat, budget, cutoff and alerts |
| `GET /matching-runs/:id/results` | Paged results with outcome filter and search |
| `POST /matching-runs/:id/overrides` and `DELETE .../overrides/:overrideId` | Add or remove an exclusion |
| `POST /matching-runs/:id/recalculate` | Refresh a draft after seats, budget or applications changed |
| `POST /matching-runs/:id/confirm` | Make the awards |
| `POST /matching-runs/:id/discard` and `POST /matching-runs/:id/close` | Discard a draft; end a confirmed run |
| `POST /matching-runs/:id/decline` | Record a decline and return the suggested replacement |
| `GET` and `POST /matching-runs/:id/replacements` | List suggested replacements; approve one |
| `GET /matching-runs/:id/export` | CSV export |
| `GET /matching-runs/me` | The logged-in student's own confirmed results only |

Register `/me` and `/candidates` before `/:id`. The student ID comes from the JWT, never the request.

---

## Build order

Each step: tests first (Jest + supertest, `__mockPrisma`), then migration, backend and frontend. The backend of every step is done.

| # | Step | Done when | Size |
|---|---|---|---|
| 1 (done) | Fix the four existing problems | An award over the limit is refused; reports use `limit`; missing values no longer rank as 0; award numbers can't repeat | M |
| 2 (backend done) | Eligibility rules | Failed applicants are left out of the ranking, with reasons saved | M |
| 3 (backend done) | Matcher, drafts, overrides and confirm | The worked example passes; a confirmed run creates the right awards | L |
| 4 (backend done) | Waitlist, declines and replacements | Declining suggests the right student; approval awards them | M |
| 5 (backend done) | Recommendations, student results and CSV export | Each student sees only their own result and reason | M |

### Tests the matcher must cover

- The worked example, including Ben's decline.
- The same input in a different order gives the same result.
- No run exceeds its seats or budget, or gives a student two grants.
- A tie for the last seat is decided by income, then by date.
- A student waitlisted early who wins another grant later ends as conflict-skipped.
- Confirm is refused when seats, budget or awards changed after the draft.
- A student cannot read another student's result.

---

## Sample roster: do not use as the expected result

- It matches by score, while this plan matches by rank, so the awards will differ.
- The mockup shows 1 conflict-skipped student. The CSV has none, but has 1 declined.
- Grant B has 6 empty seats, yet 14 waitlisted students fall within the GWA and income ranges of its
  awardees. The CSV has no column that explains this.
- STU-004 is labelled "Near-Miss Missing-Doc" but was awarded.
- STU-050 and STU-051 are labelled as a #50/#51 cutoff tie, but won different grants with different scores.
- Every waitlisted row says "#1+", so there is no usable waitlist order.

---

## Open items

**For the client**
- **Is family income monthly or yearly?** The profile form only says "Income". Existing records may mix
  both. Needed before anyone sets an income rule, because that rule and the tie-breaker depend on it.
- Are they fine with rank order, a minimum of 2 sponsorships and no stacking? These differ from their document.

**For the team**
- Can a coordinator include sponsorships handled by another coordinator? Built as suggested: only
  their own; system admins can include any.
- Does delisting a grantee free the seat and budget? Built as: no, delisted and graduated
  grantees keep using a seat. Raise the limit to refill one.

**Assumed unless someone objects**
- All sponsorships in a run share one academic year.
- A sponsorship can be in only one draft or confirmed run at a time. Closing the run releases it.
- A student with the same rank in two sponsorships gets the one with the higher allowance.
