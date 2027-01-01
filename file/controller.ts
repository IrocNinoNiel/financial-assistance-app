import { Request, RequestHandler, Response, Router } from "express";
import fs from "fs/promises";
import { validate as isUuid } from "uuid";
import multer from "multer";
import { ResponseHandler } from "../response";
import { extractUserFromToken, FileTypeResponse, SUCCESS_MESSAGES, VALIDATION_MESSAGES } from "../utils";
import path from "path";
import { fileDelete, fileUpload, findFileTypeId, getAllFileType, imageUpload } from "./service";
import { validateFileId, validateStudentId } from "../middleware/validation";
import { contentMatchesType } from "./contentCheck";
import { ownFileOrStaff, ownStudentOrStaff } from "../middleware/ownership";



export default () => {

  const storage = multer.diskStorage({
      destination: (req, file, cb) => {
          cb(null, "uploads/docs/");
        },
        filename: (req, file, cb) => {
          const epochMilliseconds = Date.now();
          cb(null, `${epochMilliseconds}-${file.originalname}`);
      }
  });
    
  const fileFilter = (req: any, file: any, cb: any) => {
    const allowedTypes = /pdf|docx?|png|jpe?g/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const allowedMimes = /application\/pdf|application\/vnd\.openxmlformats|application\/msword|image\/(png|jpe?g)/;
    const mimetype = allowedMimes.test(file.mimetype);

    if (extname && mimetype) {
      return cb(null, true);
    } else {
      return cb(new Error(VALIDATION_MESSAGES.INVALID_FILE_TYPE), false);
    }
  };
    
  const upload = multer({
      storage,
      fileFilter,
      limits: { fileSize: 10 * 1024 * 1024 },
  }).single("applicationForm");

  const storageImage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, "uploads/images/");
      },
      filename: (req, file, cb) => {
        const epochMilliseconds = Date.now();
        cb(null, `${epochMilliseconds}-${file.originalname}`);
    }
  });
  
  const fileFilterImage = (req: any, file: any, cb: any) => {
    const allowedTypes = /png|JPEG|jpg?/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
  
    if (extname && mimetype) {
      return cb(null, true);
    } else {
      return cb(new Error(VALIDATION_MESSAGES.INVALID_IMG_TYPE), false);
    }
  };
  
  const uploadImage = multer({
    storage: storageImage, 
    fileFilter: fileFilterImage,
    limits: { fileSize: 10 * 1024 * 1024 },
  }).single("profilePic");

    const fileAPI = Router();

    /** Runs an upload, then `save`. The stored file is removed again when anything is refused or fails. */
    const handleUpload = (parse: RequestHandler, save: (req: Request, res: Response) => Promise<void>): RequestHandler =>
      (req, res) => parse(req, res, async (err: any) => {
        try {
          if (err) throw err;
          if (!req.file) throw new Error(VALIDATION_MESSAGES.NO_FILE);
          if (!(await contentMatchesType(req.file.path))) throw new Error(VALIDATION_MESSAGES.FILE_CONTENT_INVALID);
          await save(req, res);
        } catch (error) {
          if (req.file) await fs.rm(req.file.path, { force: true }).catch(() => undefined);
          console.error("Upload failed:", error.message);
          ResponseHandler.invalidRequest(req, res, { message: error.message });
        }
      });

    fileAPI.post('/:studentId', validateStudentId, ownStudentOrStaff, handleUpload(upload, async (req, res) => {
      const { userId } = extractUserFromToken(req.headers.authorization);
      const { fileTypeId } = req.body;
      if (!fileTypeId) throw new Error(VALIDATION_MESSAGES.MISSING_FILE_TYPE_ID);
      if (!isUuid(fileTypeId) || !(await findFileTypeId(fileTypeId))) throw new Error(VALIDATION_MESSAGES.INVALID_FILE_TYPE_ID);

      await fileUpload(String(req.params.studentId), req.file.filename, req.file.mimetype, fileTypeId, req.file.path, userId);
      ResponseHandler.created(req, res, SUCCESS_MESSAGES.FILE_SAVED);
    }));

    fileAPI.put('/image', handleUpload(uploadImage, async (req, res) => {
      const { userId } = extractUserFromToken(req.headers.authorization);
      await imageUpload(userId, req.file.filename);
      ResponseHandler.created(req, res, SUCCESS_MESSAGES.IMAGE_SAVED);
    }));

    fileAPI.get('/file-type',async ( req, res) => {
       try {
          const data: FileTypeResponse[] = await getAllFileType( );
          ResponseHandler.ok(req, res, data);
        } catch (err) {
            ResponseHandler.invalidRequest(req,res , err.message);
        }
    })

    fileAPI.delete('/:fileId', validateFileId, ownFileOrStaff, async (req, res) => {
      try {
        await fileDelete( String(req.params.fileId) );
        ResponseHandler.deleted(req, res, SUCCESS_MESSAGES.FILE_DELETED);
      } catch (err) {
        ResponseHandler.invalidRequest(req, res, err.message);
      }
    })

    return fileAPI;
}


