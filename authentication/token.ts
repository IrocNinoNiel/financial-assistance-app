import crypto from "crypto";
import jwt from "jsonwebtoken";
import { binaryToUuid } from "../utils";

/** Changes whenever the password does, so a token made with an older password can be refused. */
export const passwordVersion = (passwordHash: string): string =>
  crypto.createHmac("sha256", process.env.SECRET_KEY).update(passwordHash).digest("hex").slice(0, 16);

export const signToken = (user: { id: Uint8Array; username: string; password: string }): string =>
  jwt.sign(
    { userId: binaryToUuid(user.id), username: user.username, pv: passwordVersion(user.password) },
    process.env.SECRET_KEY,
    { expiresIn: "7D" }
  );
