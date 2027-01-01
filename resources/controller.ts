import { Router, Request, Response, NextFunction } from "express";
import { ResponseHandler } from "../response";
import { ERROR_MESSAGES } from "../utils/constant";
import { getQueryParams, QueryParams } from "../utils";
import {
    createResource,
    deleteResource,
    doesResourceExist,
    downloadResource,
    getAllResources,
    getOneResource,
    getResourceFile,
    updateResource,
    ResourcePayload,
    ResourceResponse
} from "./service";
import { upload } from "../middleware/uploads";
import { allowRoles, authentication } from "../middleware/authentication";
import path from "path";

const UPLOADS_ROOT = path.resolve("uploads");

/**
 * Resolves a stored file path and refuses anything outside the uploads folder, so a bad
 * `file_path` value can never serve arbitrary files from the server.
 */
const resolveUploadPath = (storedPath: string): string | null => {
    const resolved = path.resolve(storedPath);
    return resolved.startsWith(UPLOADS_ROOT + path.sep) ? resolved : null;
};

// Middleware to check if resource exists
const checkResourceExists = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const resourceId = req.params.resourceId as string;
        const exists = await doesResourceExist(resourceId);
        if (!exists) {
            ResponseHandler.invalidRequest(req, res, "Resource not found");
            return;
        }
        next();
    } catch (err) {
        ResponseHandler.invalidRequest(req, res, err.message);
    }
};

export default () => {
    const resourceAPI = Router();

    // Create resource (admin only)
    resourceAPI.post(
        '/',
        authentication,
        allowRoles('system admin', 'financial assistance coordinator'),
        upload.single("file"),
        async (req: Request, res: Response): Promise<void> => {
            try {
                if (!req.file) {
                    ResponseHandler.invalidRequest(req, res, "File is required");
                    return;
                }

                const authHeader: string = req.headers.authorization as string;
                const payload: ResourcePayload = {
                    title: req.body.title,
                    description: req.body.description,
                    category: req.body.category
                };

                if (!payload.title) {
                    ResponseHandler.invalidRequest(req, res, "Title is required");
                    return;
                }

                const response: ResourceResponse = await createResource(payload, req.file, authHeader);
                ResponseHandler.created(req, res, response);
            } catch (err) {
                ResponseHandler.invalidRequest(req, res, err.message);
            }
        }
    );

    // Update resource
    resourceAPI.put(
        '/:resourceId',
        authentication,
        allowRoles('system admin', 'financial assistance coordinator'),
        checkResourceExists,
        upload.single("file"),
        async (req: Request, res: Response): Promise<void> => {
            try {
                const authHeader: string = req.headers.authorization as string;
                const resourceId = req.params.resourceId as string;
                const payload: ResourcePayload = {
                    title: req.body.title,
                    description: req.body.description,
                    category: req.body.category
                };

                if (!payload.title) {
                    ResponseHandler.invalidRequest(req, res, "Title is required");
                    return;
                }

                const response: ResourceResponse = await updateResource(
                    payload,
                    resourceId,
                    req.file,
                    authHeader
                );
                ResponseHandler.updated(req, res, response);
            } catch (err) {
                ResponseHandler.invalidRequest(req, res, err.message);
            }
        }
    );

    // Delete resource (soft delete)
    resourceAPI.delete(
        '/:resourceId',
        authentication,
        allowRoles('system admin', 'financial assistance coordinator'),
        checkResourceExists,
        async (req: Request, res: Response): Promise<void> => {
            try {
                const resourceId = req.params.resourceId as string;
                await deleteResource(resourceId);
                ResponseHandler.updated(req, res, "Resource deleted successfully");
            } catch (err) {
                ResponseHandler.invalidRequest(req, res, err.message);
            }
        }
    );

    // Get single resource
    resourceAPI.get('/:resourceId', checkResourceExists, async (req: Request, res: Response): Promise<void> => {
        try {
            const resourceId = req.params.resourceId as string;
            const response: ResourceResponse | null = await getOneResource(resourceId);
            ResponseHandler.ok(req, res, response);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    });

    // Get all resources (public - no auth required for listing)
    resourceAPI.get('/', async (req: Request, res: Response): Promise<void> => {
        try {
            const params: QueryParams = getQueryParams(req);
            const response: ResourceResponse[] = await getAllResources(params);
            ResponseHandler.ok(req, res, response);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    });

    // Download resource file
    resourceAPI.get('/:resourceId/download', checkResourceExists, async (req: Request, res: Response): Promise<void> => {
        try {
            const resourceId = req.params.resourceId as string;
            const resource = await downloadResource(resourceId);

            if (!resource) {
                ResponseHandler.invalidRequest(req, res, "Resource not found");
                return;
            }

            const filePath = resolveUploadPath(resource.file_path);
            if (!filePath) {
                ResponseHandler.invalidRequest(req, res, ERROR_MESSAGES.RESOURCE_FILE_UNAVAILABLE);
                return;
            }
            res.download(filePath, resource.file_name, (err) => {
                if (err && !res.headersSent) {
                    ResponseHandler.invalidRequest(req, res, ERROR_MESSAGES.RESOURCE_FILE_UNAVAILABLE);
                }
            });
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    });

    // View resource file inline in the browser (e.g. a PDF form). Not counted as a download.
    resourceAPI.get('/:resourceId/view', checkResourceExists, async (req: Request, res: Response): Promise<void> => {
        try {
            const resource = await getResourceFile(req.params.resourceId as string);
            const filePath = resource ? resolveUploadPath(resource.file_path) : null;
            if (!filePath) {
                ResponseHandler.invalidRequest(req, res, ERROR_MESSAGES.RESOURCE_FILE_UNAVAILABLE);
                return;
            }
            res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(resource.file_name)}"`);
            res.sendFile(filePath, (err) => {
                if (err && !res.headersSent) {
                    ResponseHandler.invalidRequest(req, res, ERROR_MESSAGES.RESOURCE_FILE_UNAVAILABLE);
                }
            });
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    });

    return resourceAPI;
};
