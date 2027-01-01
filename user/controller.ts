import { Router } from "express";
import { ResponseHandler } from "../response";
import { deleteUserService, getAllUsers, getOneUser, updateUserService } from "./service";
import { validateUpdateUserInput, validateUserId } from "../middleware/validation";
import { RegisterRequest, SUCCESS_MESSAGES, UpdateUserRequest, UserParameter } from "../utils";
import { allowRoles } from "../middleware/authentication";
import { ownAccountOrAdmin, ownAccountOrStaff } from "../middleware/ownership";



/** Undefined when the value is missing or not a whole number. */
const toWholeNumber = (value: unknown): number | undefined =>
    /^\d+$/.test(String(value)) ? Number(value) : undefined;

export default () => {

    const userAPI = Router();

    userAPI.get('/', allowRoles('system admin', 'financial assistance coordinator'), async (req, res) => {

        try {
            const parameter: UserParameter = {
                sponsor: req.query.sponsor as string || "false",
                limit: toWholeNumber(req.query.limit),
                offset: toWholeNumber(req.query.offset),
            };
            
            const data = await getAllUsers( parameter );
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res , err.message);
        }
    });

    userAPI.get('/:userId', validateUserId, ownAccountOrStaff, async (req, res) => {

        try {

            const { userId } = req.params;
            const baseUrl = `${req.protocol}://${req.get('host')}`;
            const data = await getOneUser( userId, baseUrl );
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res , err.message);
        }
    });

    userAPI.put('/:userId', validateUpdateUserInput, ownAccountOrAdmin, async (req, res) => {

        try {
            const value: UpdateUserRequest = req.body;
            const { userId } = req.params;
            const data = await updateUserService( value, userId, req.headers.authorization );
            ResponseHandler.updated(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res , err.message);
        }
    });

    userAPI.delete('/:userId', allowRoles('system admin'), validateUserId, async (req, res) => {

        try {
            const { userId } = req.params;
            await deleteUserService( userId, req.headers.authorization );
            ResponseHandler.deleted(req, res, SUCCESS_MESSAGES.USER_DELETED);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res , err.message);
        }
    });

    return userAPI;
}


