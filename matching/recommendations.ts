import { matching_outcome } from "@prisma/client";
import { RuleFailure } from "../sponsorship/eligibility";
import { formatMessage, MATCHING_MESSAGES as M } from "../utils";

/** Rule-based texts and alerts built from a run's results. Pure. */

export type GrantOutcome = {
  sponsorshipId: string;
  sponsorshipName: string;
  outcome: matching_outcome;
  rank: number | null;
  score: number | null;
  waitlistPosition: number | null;
  tieBroken: boolean;
  isReplacement: boolean;
  reasons: RuleFailure[];
  remarks: string | null;
};

/** Only one thing stands between the student and being eligible. */
export const isNearMiss = (g: GrantOutcome): boolean => g.outcome === matching_outcome.INELIGIBLE && g.reasons.length === 1;

// What best describes a student across grants, strongest first.
export const PRECEDENCE: matching_outcome[] = ["AWARDED", "DECLINED", "WAITLISTED", "CONFLICT_SKIPPED", "EXCLUDED", "INELIGIBLE"];
export const overallOutcome = (grants: GrantOutcome[]): matching_outcome =>
  PRECEDENCE.find((o) => grants.some((g) => g.outcome === o));

const reasonText = (g: GrantOutcome) => g.reasons.map((r) => r.message).join(" ");

const text = (template: string, g: GrantOutcome, reason = ""): string =>
  formatMessage(template, { name: g.sponsorshipName, position: g.waitlistPosition ?? "", reason });

/** What staff should know or do next for one student. */
export const staffRecommendation = (grants: GrantOutcome[]): string =>
  PRECEDENCE.flatMap((outcome) => grants.filter((g) => g.outcome === outcome)).map((g) => {
    switch (g.outcome) {
      case "AWARDED": return text(g.isReplacement ? M.STAFF_REPLACEMENT : M.STAFF_AWARDED, g);
      case "DECLINED": return text(M.STAFF_DECLINED, g);
      case "WAITLISTED": return text(M.STAFF_WAITLISTED, g);
      case "CONFLICT_SKIPPED": return text(M.STAFF_CONFLICT_SKIPPED, g);
      case "EXCLUDED": return text(M.STAFF_EXCLUDED, g, g.remarks);
      case "INELIGIBLE": return text(isNearMiss(g) ? M.STAFF_NEAR_MISS : M.STAFF_INELIGIBLE, g, reasonText(g));
    }
  }).join(" ");

/** What the student is told. Never includes staff remarks, scores or other students. */
export const studentMessage = (g: GrantOutcome): string => text(M[`STUDENT_${g.outcome}`], g, reasonText(g));

export type GrantSummary = {
  sponsorshipId: string;
  sponsorshipName: string;
  /** Free seats when the results were calculated. */
  seats: number;
  awarded: number;
  unfilled: number;
  waitlisted: number;
  allowance: number;
  /** Fund left after this run's awards. */
  leftoverBudget: number;
  /** Rank and score of the last awarded applicant. */
  cutoff: { rank: number; score: number } | null;
  tieAtCutoff: boolean;
};

export type Alert = { code: "TIE_AT_CUTOFF" | "UNFILLED_SEATS" | "LEFTOVER_BUDGET" | "OVERRIDES"; sponsorshipId: string | null; message: string };

export const buildAlerts = (grants: GrantSummary[], overrides: number): Alert[] => {
  const alerts: Alert[] = [];
  for (const g of grants) {
    const add = (code: Alert["code"], values = {}) =>
      alerts.push({ code, sponsorshipId: g.sponsorshipId, message: formatMessage(M[`ALERT_${code}`], { name: g.sponsorshipName, ...values }) });
    if (g.tieAtCutoff) add("TIE_AT_CUTOFF");
    if (g.unfilled > 0) add("UNFILLED_SEATS", { count: g.unfilled });
    if (g.leftoverBudget > 0 && g.leftoverBudget < g.allowance) add("LEFTOVER_BUDGET", { amount: g.leftoverBudget.toFixed(2) });
  }
  if (overrides > 0) alerts.push({ code: "OVERRIDES", sponsorshipId: null, message: formatMessage(M.ALERT_OVERRIDES, { count: overrides }) });
  return alerts;
};
