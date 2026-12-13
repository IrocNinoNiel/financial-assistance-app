import { Response, Router } from "express";
import { ResponseHandler } from "../response";
import { allowRoles } from "../middleware/authentication";
import { validateRankingReport, validateReportAdhoc, validateReportQuery } from "../middleware/validation";
import {
  GranteeType,
  ReportResult,
  adhocFromBody,
  filtersFromQuery,
  getAdhocFields,
  getAdhocReport,
  getGranteeReport,
  getSponsorsReport,
  getRankingReport,
} from "./service";

// JSON goes through ResponseHandler; PDF/XLSX are binary downloads streamed
// directly (as the document tracking PDF and resources download do).
const send = (req: any, res: Response, result: ReportResult) => {
  if (result.kind === "json") {
    ResponseHandler.ok(req, res, result.data);
    return;
  }
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
  res.setHeader("Content-Length", result.buffer.length);
  res.end(result.buffer);
};

// Admins and coordinators see everything; sponsors are scoped to their own
// sponsorships and a reduced field set (enforced in the service).
const REPORT_ROLES = ["system admin", "financial assistance coordinator", "sponsor"];

export default () => {
  const reportAPI = Router();

  reportAPI.get("/sponsors", allowRoles(...REPORT_ROLES), validateReportQuery, async (req, res) => {
    try {
      const availability = req.query.availability ? (String(req.query.availability) as "available" | "full") : null;
      const result = await getSponsorsReport(req.headers.authorization, filtersFromQuery(req.query), availability);
      send(req, res, result);
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  });

  reportAPI.get("/grantees", allowRoles(...REPORT_ROLES), validateReportQuery, async (req, res) => {
    try {
      const type = (req.query.type ? String(req.query.type) : "all") as GranteeType;
      const result = await getGranteeReport(req.headers.authorization, filtersFromQuery(req.query), type);
      send(req, res, result);
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  });

  reportAPI.get("/adhoc/fields", allowRoles(...REPORT_ROLES), async (req, res) => {
    try {
      ResponseHandler.ok(req, res, await getAdhocFields(req.headers.authorization));
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  });

  reportAPI.post("/adhoc", allowRoles(...REPORT_ROLES), validateReportAdhoc, async (req, res) => {
    try {
      const result = await getAdhocReport(req.headers.authorization, adhocFromBody(req.body, req.query));
      send(req, res, result);
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  });

  // Finalized ranking of one sponsorship, as a PDF or Excel file. Admins and coordinators only.
  reportAPI.get("/ranking/:sponsorshipId", allowRoles("system admin", "financial assistance coordinator"), validateRankingReport, async (req, res) => {
    try {
      const format = String(req.query.format ?? "pdf").toLowerCase() as "pdf" | "xlsx";
      send(req, res, await getRankingReport(req.headers.authorization, req.params.sponsorshipId, format));
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  });

  return reportAPI;
};
