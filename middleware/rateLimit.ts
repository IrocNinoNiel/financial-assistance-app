import rateLimit from "express-rate-limit";
import { StatusCodes } from "http-status-codes";
import { InvalidResponseEntity } from "../response/responseEntities";
import { VALIDATION_MESSAGES } from "../utils";

/** Counts per address and account, so one person's mistakes do not lock out everyone behind a shared address. */
const limitBy = (field: string, max: number, skipSuccessfulRequests: boolean) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    skipSuccessfulRequests,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => `${req.ip}|${String(req.body?.[field] ?? "").toLowerCase()}`,
    handler: (req, res) => {
      res.status(StatusCodes.TOO_MANY_REQUESTS).send(new InvalidResponseEntity(VALIDATION_MESSAGES.TOO_MANY_ATTEMPTS));
    },
  });

/** 10 wrong passwords per account in 15 minutes. */
export const loginLimit = limitBy("username", 10, true);
/** 5 reset emails per account in 15 minutes. */
export const passwordResetLimit = limitBy("email", 5, false);
