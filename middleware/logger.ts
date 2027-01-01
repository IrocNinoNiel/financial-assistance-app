import { NextFunction, Request, Response } from "express";

/** Logs the method and path only: bodies, queries and reset links hold passwords and personal data. */
export function logger(req: Request, res: Response, next: NextFunction) {
    console.log(req.method, req.path.replace(/(validate-reset-token\/).+/, "$1***"));
    next();
}
