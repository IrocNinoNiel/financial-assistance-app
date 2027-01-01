import jwt from "jsonwebtoken";
import { ERROR_MESSAGES } from "./constant";
import { QueryParams } from "./types";


export function uuidToBinary(uuid: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(uuid.replace(/-/g, ''), 'hex');

  return new Uint8Array(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  );
}


export function binaryToUuid(binary: Uint8Array): string {
  try {
    const hex = Array.from(binary).map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  } catch ( err ) {
    console.log("Error converting binary to uuid: ", binary);
  }
}

export const extractUserFromToken = (authHeader: any): { email: string, userId: string } => {


  if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new Error(ERROR_MESSAGES.INVALID_HEADER);
  } 
  
  const token = authHeader.split(' ')[1];
  const secretKey = process.env.SECRET_KEY;

  if (!secretKey) {
      throw new Error("Server configuration error: SECRET_KEY is not defined.");
  }

  try {
      const decoded = jwt.verify(token, secretKey);
      return {
          email: decoded.email,
          userId: decoded.userId
      };
  } catch (err) {
      throw new Error("Invalid or expired token.");
  }
};

export const getQueryParams = (req: any): QueryParams => {
  const { offset, limit, search, sort, mine, cityMunId, sponsorshipCriterionId, sponsorshipId, studentId, applicationStage, applicationStatus, status, academic_year_id, sponsor_id, duration_from, duration_to, batch_number, openOnly } = req.query;
  return {
    offset: offset && !isNaN(Number(offset)) ? Number(offset) : 0,
    limit: limit && !isNaN(Number(limit)) ? Number(limit) : 50,
    search: (search && search !== 'undefined' && search !== 'null') ? String(search) : '',
    sort: (sort && sort !== 'undefined' && sort !== 'null') ? String(sort) : 'desc',
    mine: (mine && mine !== 'undefined' && mine !== 'null') ? (String(mine).toLowerCase() == "true" ? true : false) : false,
    cityMunId: cityMunId && !isNaN(Number(cityMunId)) ? Number(cityMunId) : null,
    sponsorshipCriterionId: sponsorshipCriterionId,
    sponsorshipId: sponsorshipId,
    studentId: studentId,
    applicationStage: applicationStage,
    applicationStatus: applicationStatus,
    status: (status && status !== 'undefined' && status !== 'null') ? String(status) : null,
    academic_year_id: (academic_year_id && academic_year_id !== 'undefined' && academic_year_id !== 'null') ? String(academic_year_id) : null,
    sponsor_id: (sponsor_id && sponsor_id !== 'undefined' && sponsor_id !== 'null') ? String(sponsor_id) : null,
    duration_from: (duration_from && duration_from !== 'undefined' && duration_from !== 'null') ? String(duration_from) : null,
    duration_to: (duration_to && duration_to !== 'undefined' && duration_to !== 'null') ? String(duration_to) : null,
    batch_number: batch_number && !isNaN(Number(batch_number)) ? Number(batch_number) : null,
    openOnly: String(openOnly).toLowerCase() === 'true',
  };
};
// Calendar dates in this system are Philippine dates. These helpers keep the
// YYYY-MM-DD <-> Date conversion in one place so "today" and stored dates agree
// regardless of the server's own timezone.
const MANILA_TZ = 'Asia/Manila';

// Formats a Date as the YYYY-MM-DD calendar date it falls on in Manila.
export const toManilaDateString = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-CA', { timeZone: MANILA_TZ });
};

// Today's calendar date in Manila, as YYYY-MM-DD.
export const manilaToday = (): string => toManilaDateString(new Date()) as string;

// Parses a strict YYYY-MM-DD string into the Date of Manila midnight on that
// day. Returns null for anything that is not a real calendar date.
export const parseManilaDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00+08:00`);
  if (isNaN(date.getTime()) || toManilaDateString(date) !== value) return null;
  return date;
};

/** Father + mother + guardian income of a student row; null when none is filled in. */
export const combinedFamilyIncome = (s: any): number | null => {
  const incomes = [s?.father_income, s?.mother_income, s?.guardian_income].filter((v) => v !== null && v !== undefined).map(Number);
  return incomes.length ? incomes.reduce((a, b) => a + b, 0) : null;
};
