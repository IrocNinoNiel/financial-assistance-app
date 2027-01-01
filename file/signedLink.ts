import crypto from "crypto";
import { NextFunction, Request, Response } from "express";
import ResponseHandler from "../response/response";
import { ERROR_MESSAGES } from "../utils/constant";

const LINK_HOURS = 8;

const sign = (fileName: string, expires: number): string =>
  crypto.createHmac("sha256", process.env.SECRET_KEY).update(`${fileName}:${expires}`).digest("hex");

/**
 * A link to a student document that works without a sign-in header, so it can open in a new tab.
 * Only hand it to someone who may see the document. It stops working after 8 hours.
 */
export const documentUrl = (fileName: string): string => {
  const expires = Date.now() + LINK_HOURS * 60 * 60 * 1000;
  return `/uploads/docs/${encodeURIComponent(fileName)}?expires=${expires}&signature=${sign(fileName, expires)}`;
};

/** Serves a student document only through a link made by `documentUrl`. */
export const requireSignedLink = (req: Request, res: Response, next: NextFunction) => {
  try {
    const expires = Number(req.query.expires);
    const given = Buffer.from(String(req.query.signature));
    const expected = Buffer.from(sign(decodeURIComponent(req.path.slice(1)), expires));
    if (expires > Date.now() && given.length === expected.length && crypto.timingSafeEqual(given, expected)) return next();
  } catch {
    // A malformed path: refused below.
  }
  ResponseHandler.forbidden(req, res, ERROR_MESSAGES.UNAUTHORIZED);
};
