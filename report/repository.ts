import { PrismaClient } from "@prisma/client";
import { GRANTEE_STATUSES } from "../utils";

// Raw Prisma access for reports. Where clauses are assembled in the service.

// Everything a grantee row needs for any report column, including the ad hoc
// address/school lookups.
const GRANTEE_INCLUDE = {
  student: {
    include: {
      college_school: true,
      permanent_barangay: true,
      permanent_citynum: true,
      permanent_province: true,
      permanent_region: true,
      current_barangay: true,
      current_citynum: true,
      current_province: true,
      current_region: true,
    },
  },
  sponsorship: { include: { academicYear: true } },
};

// Default report order: sponsorship, batch, then grantee name.
const GRANTEE_ORDER: any[] = [
  { sponsorship: { name: "asc" } },
  { sponsorship: { batch_number: "asc" } },
  { student: { last_name: "asc" } },
  { student: { first_name: "asc" } },
];

export const countGranteesRepo = (prisma: PrismaClient, where: any) =>
  prisma.sponsorshipApplication.count({ where });

export const findGranteesRepo = (prisma: PrismaClient, where: any, skip?: number, take?: number) =>
  prisma.sponsorshipApplication.findMany({
    where,
    include: GRANTEE_INCLUDE,
    orderBy: GRANTEE_ORDER,
    skip,
    take,
  });

// Grantee counts per sponsorship (sponsorship + batch is one group, since each
// sponsorship carries exactly one batch number).
export const countGranteesBySponsorshipRepo = (prisma: PrismaClient, where: any) =>
  prisma.sponsorshipApplication.groupBy({
    by: ["sponsorship_id"],
    where,
    _count: { _all: true },
  });

export const findSponsorshipsRepo = (prisma: PrismaClient, where: any) =>
  prisma.sponsorship.findMany({
    where,
    include: { academicYear: true },
    orderBy: [{ name: "asc" }, { batch_number: "asc" }],
  });

export const countAwardedBySponsorshipRepo = (prisma: PrismaClient, sponsorshipIds: Uint8Array[]) =>
  prisma.sponsorshipApplication.groupBy({
    by: ["sponsorship_id"],
    where: {
      sponsorship_id: { in: sponsorshipIds as any },
      application_status: { in: GRANTEE_STATUSES as any },
      record_status: true,
    },
    _count: { _all: true },
  });

export const findSponsorshipsByIdRepo = (prisma: PrismaClient, ids: Uint8Array[]) =>
  prisma.sponsorship.findMany({
    where: { id: { in: ids as any }, record_status: true },
    select: { id: true, sponsor_id: true, name: true, batch_number: true },
  });

export const findAcademicYearsRepo = (prisma: PrismaClient, where: any) =>
  prisma.academicYear.findMany({
    where,
    select: { date_from: true, date_to: true },
  });

export const findUserNameRepo = (prisma: PrismaClient, id: Uint8Array) =>
  prisma.user.findUnique({
    where: { id: id as any },
    select: { first_name: true, last_name: true, email: true },
  });
