import { binaryToUuid, ChangePasswordRequest, extractUserFromToken, LoginRequest, RegisterRequest, AuthResponse, uuidToBinary, VALIDATION_MESSAGES } from "../utils";
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { changePasswordRepo, checkEmailExistsRepo, checkRoleRepo, checkUserExists, checkUsernameExistsRepo, getPermission, getRoleRepo, getSessionUserRepo, getUserDetails, getUserRoleRepo, registerRepo, getUserByEmailRepo, createPasswordResetTokenRepo, getPasswordResetTokenRepo, markTokenAsUsedRepo, resetPasswordRepo } from "./repository";
import { convertToUser, toUserPermissionResponse } from "../utils/converter";
import { Prisma, student, user } from "@prisma/client";
import { checkIfStudentRepo, registerStudentRepo } from "../student/repository";
import { getOneStudentUsingUserId } from "../student/service";
import { sendPasswordResetEmail } from "../utils/email";
import { passwordVersion, signToken } from "./token";

export const registerService = async ( data: RegisterRequest, isStudent: boolean = false ) => {

    if(isStudent) {
        const studentRole = await getRoleRepo("Student");
        data.roleId = binaryToUuid(studentRole.id);
    }

    const hashedPassword = await bcrypt.hash(data.password, 10);

    const user: Prisma.userUncheckedCreateInput = convertToUser(data, hashedPassword);
    const result: any = await registerRepo(user);

    let studentId = null;
    const student = await checkIfStudentRepo(binaryToUuid(result.id));

    if(student) {

        const studentData: Prisma.studentUncheckedCreateInput = {  
            user_id: result.id,
            first_name: result.first_name,
            last_name: result.last_name,
            email: result.email,
            mobile_number: result.mobile_number
        };
        
        const student: student = await registerStudentRepo(studentData);
        studentId = binaryToUuid(student.id);
    }



    const token = signToken(result);

    const permission: any[] = await getPermission( binaryToUuid(user.role_id) );
    const converted: any = toUserPermissionResponse(permission);

    const userData: AuthResponse =  {
        "user": result.username,
        "studentId": studentId,
        "userId": binaryToUuid(result.id),
        "token": token,
        "permissions": converted
    };

    return userData

}

export const loginService = async ( data: LoginRequest ) => {

    const user: any = await checkUserExists(data.username);
    if (!user) {
        throw new Error(VALIDATION_MESSAGES.LOGIN_FAILED);
    }
    const isPasswordValid = await bcrypt.compare(data.password, user.password);

    if (!isPasswordValid) {
        throw new Error(VALIDATION_MESSAGES.LOGIN_FAILED);
    }  

    const token = signToken(user);

    let studentId = null;
    const student = await checkIfStudentRepo(binaryToUuid(user.id));
    if(student) {
        const studentDetails: any = await getOneStudentUsingUserId(binaryToUuid(user.id));

        // another if to ensure that it is a student not a admin
        if( studentDetails ) {
            studentId = binaryToUuid(studentDetails.id);
        }
    }

    const permission: any[] = await getPermission( binaryToUuid(user.role_id) );
    const converted: any = toUserPermissionResponse(permission);

    return {
        user: user.username,
        userId: binaryToUuid(user.id),
        studentId: studentId,
        token: token,
        permissions: converted
    } as AuthResponse;
    
}

export const getAuthDetails = async( authHeader: any ) => {
    const userDetails = extractUserFromToken(authHeader);
    const user: user = await getUserDetails( userDetails.userId );
    const permission: any[] = await getPermission( binaryToUuid(user.role_id) );
    const converted: any = toUserPermissionResponse(permission);

    let studentId = null;
    const student = await checkIfStudentRepo(binaryToUuid(user.id));
    if(student) {
        const studentDetails: any = await getOneStudentUsingUserId(binaryToUuid(user.id));
        if( studentDetails ) {
            studentId = binaryToUuid(studentDetails.id);
        }
    }

    return {
        user: user.username,
        userId: binaryToUuid(user.id),
        studentId: studentId,
        permissions: converted
    } as AuthResponse;
}

export const checkRole = async ( roleId: string) => {
    return checkRoleRepo(roleId);
}

export const changePasswordService = async ( data: ChangePasswordRequest, authHeader: any ) => {

    const userDetails = extractUserFromToken(authHeader);
    const userId = userDetails.userId;
    const user = await getUserDetails( userId );
    if (!(await bcrypt.compare(data.currentPassword, user.password))) {
        throw new Error(VALIDATION_MESSAGES.CURRENT_PASSWORD_WRONG);
    }
    const hashedPassword = await bcrypt.hash(data.password, 10);

    await changePasswordRepo( userId, hashedPassword );
}

export const checkEmailExists = async ( email: string, userId?: string ): Promise<Boolean> => {
    return checkEmailExistsRepo( email, userId);
}

export const checkUsernameExists  = async ( username: string, userId?: string ): Promise<Boolean> => {
    return checkUsernameExistsRepo( username, userId);
}

export const getUserRole = async ( userId: string ) => {
    return getUserRoleRepo( userId );
}

// Password Reset Services
export const forgotPasswordService = async (email: string): Promise<{ message: string }> => {
    const user = await getUserByEmailRepo(email);

    if (!user) {
        // Return success message even if user not found (security best practice)
        return { message: 'If an account with that email exists, a password reset link has been sent.' };
    }

    // Generate secure token
    const resetToken = crypto.randomBytes(32).toString('hex');

    // Token expires in 1 hour
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    // Save token to database
    await createPasswordResetTokenRepo(user.id, resetToken, expiresAt);

    // Send email
    // Not awaited: a failure or a slow mail server would reveal that the account exists.
    sendPasswordResetEmail(email, resetToken).catch((error) => console.error('Failed to send password reset email:', error));

    return { message: 'If an account with that email exists, a password reset link has been sent.' };
};

export const resetPasswordService = async (token: string, newPassword: string): Promise<{ message: string }> => {
    // Find valid token
    const resetToken = await getPasswordResetTokenRepo(token);

    if (!resetToken) {
        throw new Error('Invalid or expired reset token');
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password
    await resetPasswordRepo(resetToken.user_id, hashedPassword);

    // Mark token as used
    await markTokenAsUsedRepo(token);

    return { message: 'Password has been reset successfully' };
};

export const validateResetToken = async (token: string): Promise<{ valid: boolean }> => {
    const resetToken = await getPasswordResetTokenRepo(token);
    return { valid: resetToken !== null };
}

/** False once the account is deleted, or the password has changed since the token was made. */
export const isSessionValid = async ( token: { userId?: string; pv?: string } ): Promise<boolean> => {
    const user = await getSessionUserRepo( token.userId );
    // Tokens made before this check have no `pv`. They run out within 7 days.
    return !!user && ( !token.pv || token.pv === passwordVersion(user.password) );
}
