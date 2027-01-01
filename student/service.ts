import { binaryToUuid, extractUserFromToken, GetStudentFile, PartialStudentUser, QueryParams, StudentListResponse, StudentRequest, UploadedAnnouncementFile, uuidToBinary } from "../utils";
import { v4 as uuidv4 } from 'uuid';
import { convertStudentResponseToStudent, convertToSiblingData, convertToStudentUser, toStudentFileResponse, toStudentResponse } from "../utils/converter";
import { checkIfStudentRepo, doesStudentExistRepo, getAllStudentRepo, getOneStudentRepo, isEmailTakenByAnotherStudentRepo, isOwnStudentRepo, registerSiblingsRepo, registerStudentRepo, updateSiblingsRepo, updateStudentRepo, getOneStudentUsingUserIdRepo } from './repository';
import { Prisma, student } from "@prisma/client";
import { partialUpdateUserRepo } from "../user/repository";
import { getAllFileOfStudent } from "../file/service";


export const registerStudentService = async ( data: StudentRequest, authHeader: any ) => {

    const userDetails = extractUserFromToken(authHeader);
    const userId = userDetails.userId;
   
    const studentData: Prisma.studentUncheckedCreateInput = convertStudentResponseToStudent(data, userId);
    const student: student = await registerStudentRepo(studentData);

    const siblingData: Prisma.siblingUncheckedCreateInput[] = convertToSiblingData(binaryToUuid(student.id), data.siblings);
    await registerSiblingsRepo(siblingData)

    const convertedResult = toStudentResponse(student );
    return convertedResult;
}

export const updateStudentService = async ( data: StudentRequest, authHeader: any, studentId: string ) => {

    const userDetails = extractUserFromToken(authHeader);
    const createdUserId = userDetails.userId;
    const convertedId = uuidToBinary(studentId);

    // The account behind a profile never changes, whatever `userId` the request holds.
    const { user_id, ...studentData } = convertStudentResponseToStudent(data, createdUserId);
    const student: student = await updateStudentRepo(studentData, convertedId);

    const userData: PartialStudentUser = convertToStudentUser( data );
    await partialUpdateUserRepo( userData, binaryToUuid(student.user_id));

    const siblingData: Prisma.siblingUncheckedCreateInput[] = convertToSiblingData(binaryToUuid(student.id), data.siblings);
    await updateSiblingsRepo(binaryToUuid(student.id), siblingData)

    const response = await getOneStudentRepo( studentId );
    const convertedResult = toStudentResponse( response );
    return convertedResult;
}

export const getAllStudent = async ( params: QueryParams ) => {
    const data = await getAllStudentRepo( params );
    const converted: StudentListResponse[] = data.map(item => toStudentResponse(item));
    return converted;
}

export const getOneStudent = async ( studentId: string ) => {
    const data = await getOneStudentRepo( studentId );
    if(data === null) { 
        return null;
    }

    const converted = toStudentResponse( data );
    return converted;
}

export const getOneStudentUsingUserId = async ( userId: string ) => {
    const data = await getOneStudentUsingUserIdRepo( userId );

    if(data === null) { 
        return null;
    }

    return data;
}

export const checkStudent = async (roleId: string): Promise<boolean> => {
    return await checkIfStudentRepo(roleId);   
}

export const isEmailTakenByAnotherStudent = async ( email: string, studentId: string): Promise<boolean> => {
    return await isEmailTakenByAnotherStudentRepo(email, studentId)
}

export const doesStudentExist = async ( studentId: string ): Promise<boolean> => {
    return await doesStudentExistRepo(studentId);
}

export const getStudentFiles = async ( studentId: string ): Promise<GetStudentFile[]> => { 
    const studentFiles: any[] = await getAllFileOfStudent( studentId);
    const converted: GetStudentFile[] = studentFiles.map( item => toStudentFileResponse(item));
    return converted;
}

export const isOwnStudent = async ( studentId: string, userId: string ): Promise<boolean> =>
    !!studentId && isOwnStudentRepo( studentId, userId );
