import { Router } from "express";
import { ResponseHandler } from "../response";
import { createSchool, deleteSchool, getOneSchool, getSchools, updateSchool } from "./service";
import { validateSchool, validateSchoolId } from "../middleware/validation";
import { SchoolPayload, SUCCESS_MESSAGES } from "../utils";
import { allowRoles } from "../middleware/authentication";

export default () => {

    const schoolAPI = Router();

    schoolAPI.get('/', async (req, res) => {

        try {
            const data = await getSchools();
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req,res , err.message);
        }
    });

    schoolAPI.get('/:schoolId', validateSchoolId, async (req, res) => {
        try {

            const { schoolId } = req.params;
            const data = await getOneSchool( schoolId );
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req,res , err.message);
        }
    })

    schoolAPI.post("/", allowRoles('system admin'), validateSchool, async ( req, res) => {
        try {
            const payload: SchoolPayload = req.body;
            const data = await createSchool( payload );
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    })

    schoolAPI.put("/:schoolId", allowRoles('system admin'), validateSchoolId, validateSchool, async ( req, res) => {
        try {

            const { schoolId } = req.params;
            const payload: SchoolPayload = req.body;
            const data = await updateSchool( payload, schoolId );
            ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    })

    schoolAPI.delete("/:schoolId", allowRoles('system admin'), validateSchoolId, async ( req, res) => {
        try {

            const { schoolId } = req.params;
            await deleteSchool( schoolId );
            ResponseHandler.ok(req, res, SUCCESS_MESSAGES.SCHOOL_DELETED);
        } catch (err) {
            ResponseHandler.invalidRequest(req, res, err.message);
        }
    })

    return schoolAPI;
}