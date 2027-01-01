import { Request, Response, Router } from "express";
import { ResponseHandler } from "../response";
import { allowRoles } from "../middleware/authentication";
import {
  validateMatchingDecline, validateMatchingOverride, validateMatchingOverrideId, validateMatchingReplacement,
  validateMatchingResultsQuery, validateMatchingRun, validateMatchingRunId, validateQueryParams,
} from "../middleware/validation";
import {
  addOverride, approveReplacement, closeRun, confirmRun, createRun, declineAward, discardRun, exportRun, getCandidates,
  getMyResults, getReplacements, getRun, getRunResults, listRuns, recalculateRun, removeOverride,
} from "./service";

const STAFF = ["system admin", "financial assistance coordinator"];

type Respond = (req: Request, res: Response, data: any) => unknown;
const handle = (work: (req: Request<any>, authHeader: string) => Promise<any>, respond: Respond = ResponseHandler.ok) =>
  async (req: Request, res: Response) => {
    try {
      respond(req, res, await work(req, req.headers.authorization));
    } catch (err) {
      ResponseHandler.invalidRequest(req, res, err.message);
    }
  };

// Validated already; this only turns the text into numbers and fills in the defaults.
const page = (req: Request<any>) => ({ offset: Number(req.query.offset) || 0, limit: Number(req.query.limit) || 50 });

// A file download, so it bypasses ResponseHandler like the report PDFs do.
const sendCsv: Respond = (_req, res, file) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.end(file.buffer);
};

export default () => {
  const matchingAPI = Router();
  const staff = allowRoles(...STAFF);
  const { created, updated } = ResponseHandler;

  // Before "/:runId", which would otherwise catch these paths.
  matchingAPI.get("/me", allowRoles("student"), handle((_req, auth) => getMyResults(auth)));
  matchingAPI.get("/candidates", staff, handle((_req, auth) => getCandidates(auth)));

  matchingAPI.get("/", staff, validateQueryParams, handle((req, auth) => listRuns(page(req), auth)));
  matchingAPI.post("/", staff, validateMatchingRun, handle((req, auth) => createRun(req.body, auth), created));

  matchingAPI.get("/:runId", staff, validateMatchingRunId, handle((req, auth) => getRun(req.params.runId, auth)));
  matchingAPI.get("/:runId/results", staff, validateMatchingResultsQuery, handle((req, auth) => getRunResults(req.params.runId, { ...page(req), outcome: req.query.outcome as any, search: req.query.search as string }, auth)));
  matchingAPI.get("/:runId/export", staff, validateMatchingRunId, handle((req, auth) => exportRun(req.params.runId, auth), sendCsv));
  matchingAPI.get("/:runId/replacements", staff, validateMatchingRunId, handle((req, auth) => getReplacements(req.params.runId, auth)));

  matchingAPI.post("/:runId/overrides", staff, validateMatchingOverride, handle((req, auth) => addOverride(req.params.runId, req.body, auth), created));
  matchingAPI.delete("/:runId/overrides/:overrideId", staff, validateMatchingOverrideId, handle((req, auth) => removeOverride(req.params.runId, req.params.overrideId, auth), updated));
  matchingAPI.post("/:runId/recalculate", staff, validateMatchingRunId, handle((req, auth) => recalculateRun(req.params.runId, auth), updated));
  matchingAPI.post("/:runId/confirm", staff, validateMatchingRunId, handle((req, auth) => confirmRun(req.params.runId, auth), updated));
  matchingAPI.post("/:runId/discard", staff, validateMatchingRunId, handle((req, auth) => discardRun(req.params.runId, auth), updated));
  matchingAPI.post("/:runId/close", staff, validateMatchingRunId, handle((req, auth) => closeRun(req.params.runId, auth), updated));
  matchingAPI.post("/:runId/decline", staff, validateMatchingDecline, handle((req, auth) => declineAward(req.params.runId, req.body, auth), updated));
  matchingAPI.post("/:runId/replacements", staff, validateMatchingReplacement, handle((req, auth) => approveReplacement(req.params.runId, req.body, auth), updated));

  return matchingAPI;
};
