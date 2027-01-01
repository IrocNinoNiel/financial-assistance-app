import { Response, Request } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
  AcceptedResponseEntity,
  CreatedResponseEntity,
  DeletedResponseEntity,
  ForbiddenResponseEntity,
  InternalServerErrorEntity,
  InvalidResponseEntity,
  LoginResponseEntity,
  SuccessResponseEntity,
  UnAuthorisedResponseEntity,
  UpdatedResponseEntity,
} from './responseEntities';
import { ERROR_MESSAGES } from '../utils/constant';

const ok = (req: Request, res: Response, data: any) => {
  return res.status(StatusCodes.OK).send(new SuccessResponseEntity(data));
};

const login = (req: Request, res: Response, data: any) => {
  return res.status(StatusCodes.OK).send(new LoginResponseEntity(data))
};

const created = (req: Request, res: Response, data: any) => {
  return res.status(StatusCodes.CREATED).send(new CreatedResponseEntity(data));
};

const updated = (req: Request, res: Response, data: any) => {
  return res.status(StatusCodes.OK).send(new UpdatedResponseEntity(data));
};

const deleted = (req: Request, res: Response, data: any) => {
  return res.status(StatusCodes.OK).send(new DeletedResponseEntity(data));
};

const accepted = (req: Request, res: Response, data: any) => {
  return res
    .status(StatusCodes.ACCEPTED)
    .send(new AcceptedResponseEntity(data));
};

const unauthorised = (req: Request, res: Response) => {
  return res
    .status(StatusCodes.UNAUTHORIZED)
    .send(new UnAuthorisedResponseEntity());
};

/** Raw database errors hold folder paths and code: log them and send a general message. */
const withoutInternals = (errorDetails: any): any => {
  if (Array.isArray(errorDetails?.errors)) {
    return { ...errorDetails, errors: errorDetails.errors.map((e: any) => ({ ...e, msg: withoutInternals(e.msg) })) };
  }
  const text = typeof errorDetails === 'string' ? errorDetails : errorDetails?.message;
  if (typeof text !== 'string' || !/prisma/i.test(text)) return errorDetails;
  console.error(text);
  return ERROR_MESSAGES.SERVER_ERROR;
};

const invalidRequest = (req: Request, res: Response, errorDetails:any) => {
  return res
    .status(StatusCodes.BAD_REQUEST)
    .send(new InvalidResponseEntity(withoutInternals(errorDetails)));
};

const forbidden = (req: Request, res: Response, errorDetails: any) => {
  return res
    .status(StatusCodes.BAD_REQUEST)
    .send(new ForbiddenResponseEntity(errorDetails));
};

const internalServerError = (req: Request, res: Response, errorDetails: any) => {
  return res
    .status(StatusCodes.INTERNAL_SERVER_ERROR)
    .send(new InternalServerErrorEntity(withoutInternals(errorDetails)));
};



const ResponseHandler = {
  ok,
  created,
  updated,
  login,
  deleted,
  accepted,
  unauthorised,
  invalidRequest,
  forbidden,
  internalServerError
};
export default ResponseHandler;
