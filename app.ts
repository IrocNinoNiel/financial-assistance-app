import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import routes from "./routes";
import * as dotenv from "dotenv";
import path from "path";
import { requireSignedLink } from "./file/signedLink";
import ResponseHandler from "./response/response";
import { ERROR_MESSAGES } from "./utils";

dotenv.config();

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors());

// Only these folders are public. Student documents need a signed link.
const uploads = path.join(__dirname, 'uploads');
for (const folder of ['announcement', 'images', 'schedules']) {
    app.use(`/uploads/${folder}`, express.static(path.join(uploads, folder)));
}
app.use('/uploads/docs', requireSignedLink, express.static(path.join(uploads, 'docs')));

app.use('/api/v1', routes);

// Requests Express could not read, such as broken JSON. Never send the stack trace.
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err.status >= 400 && err.status < 500) {
        ResponseHandler.invalidRequest(req, res, ERROR_MESSAGES.UNREADABLE_REQUEST);
        return;
    }
    console.error('Unhandled error:', err);
    ResponseHandler.internalServerError(req, res, ERROR_MESSAGES.SERVER_ERROR);
});

export default app;
