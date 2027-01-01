import { NextFunction, Request, Response } from "express";
import ResponseHandler from "../response/response";
import { ERROR_MESSAGES, extractUserFromToken } from "../utils";
import { getUserRole } from "../authentication/service";
import { isOwnStudent } from "../student/service";
import { getFileStudentId } from "../file/service";
import { isOtherCoordinatorsSponsorship } from "../sponsorship/service";

type Check = (req: Request, userId: string, role: string) => Promise<boolean>;

const ADMIN = "system admin";
const COORDINATOR = "financial assistance coordinator";

/** Refuses the request unless `check` allows it. */
const onlyIf = (check: Check) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = extractUserFromToken(req.headers.authorization);
    const role = await getUserRole(userId);
    if (role && (await check(req, userId, role))) return next();
    ResponseHandler.forbidden(req, res, ERROR_MESSAGES.UNAUTHORIZED);
  } catch (error) {
    console.error("Ownership check failed:", error);
    ResponseHandler.internalServerError(req, res, ERROR_MESSAGES.SERVER_ERROR);
  }
};

const isStaff = (role: string) => role === ADMIN || role === COORDINATOR;

/** Staff, or the student the `studentId` in the path or body belongs to. Run it after the ID is validated. */
export const ownStudentOrStaff = onlyIf(async (req, userId, role) =>
  isStaff(role) || isOwnStudent(String(req.params.studentId ?? req.body.studentId), userId));

/** Staff, or the student the file belongs to. */
export const ownFileOrStaff = onlyIf(async (req, userId, role) =>
  isStaff(role) || isOwnStudent(await getFileStudentId(String(req.params.fileId)), userId));

/** Staff, or the user's own account. */
export const ownAccountOrStaff = onlyIf(async (req, userId, role) =>
  isStaff(role) || String(req.params.userId).toLowerCase() === userId.toLowerCase());

/** Admins, or the user's own account. */
export const ownAccountOrAdmin = onlyIf(async (req, userId, role) =>
  role === ADMIN || String(req.params.userId).toLowerCase() === userId.toLowerCase());

/** A coordinator may only use the sponsorships assigned to them; admins may use any. */
export const ownSponsorship = onlyIf(async (req, userId, role) => {
  if (role !== COORDINATOR) return true;
  const rows = Array.isArray(req.body) ? req.body : [req.body];
  const ids = [req.params.sponsorshipId, req.query.sponsorshipId, ...rows.map((row) => row?.sponsorshipId)];
  for (const id of new Set(ids.filter(Boolean) as string[])) {
    if (await isOtherCoordinatorsSponsorship(id, userId)) return false;
  }
  return true;
});
