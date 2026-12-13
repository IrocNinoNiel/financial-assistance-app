import {
  criterionCategory,
  criterionRequiredColumn,
  customInputCriterion,
  Prisma,
  PrismaClient,
  sponsorship,
  sponsorshipCriteriaPairwise,
  sponsorshipCriterion,
  sponsorshipSchool,
  sponsorship_status,
} from "@prisma/client";
import { APPLICATION_STAGE, APPLICATION_STATUS, binaryToUuid, CriterionCategoryWithCriterion, GetAllApplicantsByStageResult, GetAllSponsorshipType, PairwiseMatrixEntry, QualifiedApplicants, QueryParams, RecordStatus, SponsorshipApplicantsWithDetails, SponsorshipCriteriaPairwise, SponsorshipCriterionModel, UpdateStudentStatus, UpdateStudentStatusRequest, uuidToBinary } from "../utils";

export const createSponsorshipRepo = async (
  data: Prisma.sponsorshipUncheckedCreateInput,
  prisma: any
): Promise<Prisma.sponsorshipUncheckedCreateInput> => {
  return await prisma.sponsorship.create({
    data
  });
};

export const createSponsorshipSchoolRepo = async (
  data: Prisma.sponsorshipSchoolUncheckedCreateInput[],
  prisma: any
): Promise<void> => {
  await prisma.sponsorshipSchool.createMany({ data, skipDuplicates: true });
};

export const getAllSponsorshipSchoolRepo = async (
  sponsorshipId: string,
  prisma: any
) => {
  return prisma.sponsorshipSchool.findMany({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
    },
    include: {
      school: { select: { school_name: true } },
    },
  });
};

export const createSponsorshipRequirementRepo = async (
  data: Prisma.sponsorshipRequirementUncheckedCreateInput[],
  prisma: any
): Promise<void> => {
  await prisma.sponsorshipRequirement.createMany({
    data,
    skipDuplicates: true,
  });
};

export const applyToSponsorshipRepo = async (
  data: Prisma.sponsorshipApplicationUncheckedCreateInput,
  prisma: any
): Promise<any> => {
  await prisma.sponsorshipApplication.create({ data });
  return prisma.sponsorshipApplication.findFirst({
    where: {
      sponsorship_id: data.sponsorship_id,
      student_id: data.student_id,
    },
    include: {
      student: {
        select: { first_name: true, middle_name: true, last_name: true },
      },
      sponsorship: {
        include: {
          requirements: { include: { fileType: { select: { name: true } } } },
        },
      },
    },
  });
};

export const getAllStudentSponsorshipRepo = async (
  studentId: string,
  params: QueryParams,
  prisma: any
): Promise<{ data: any[]; total: number }> => {
  const whereCondition: any = {
    student_id: uuidToBinary(studentId),
    record_status: true,
  };

  if (params.applicationStage) {
    whereCondition.application_stage = params.applicationStage;
  }

  if (params.applicationStatus) {
    whereCondition.application_status = params.applicationStatus;
  }

  if (params.search && params.search !== '') {
    whereCondition.sponsorship = {
      name: { contains: params.search },
    };
  }

  const skip = params.offset ?? 0;
  const take = params.limit ?? 50;

  const [data, total] = await Promise.all([
    prisma.sponsorshipApplication.findMany({
      where: whereCondition,
      skip,
      take,
      include: {
        student: {
          select: {
            first_name: true,
            middle_name: true,
            last_name: true,
            user_id: true,
            sex: true,
            college_program_name: true,
            college_year_level: true,
            current_citynum: {
              select: { citymun_desc: true },
            },
          },
        },
        sponsorship: {
          include: {
            requirements: { include: { fileType: { select: { name: true } } } },
          },
        },
      },
    }),
    prisma.sponsorshipApplication.count({ where: whereCondition }),
  ]);

  return { data, total };
};

export const getOneStudentSponsorshipRepo = async (
  sponsorshipId: string,
  prisma: any
): Promise<any> => {
  return prisma.sponsorshipApplication.findFirst({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId), // Ensure uuidToBinary returns correct binary format
    },
    include: {
      student: {
        select: {
          first_name: true,
          middle_name: true,
          last_name: true,
          user_id: true,
        },
      },
      sponsorship: {
        include: {
          requirements: { include: { fileType: { select: { name: true } } } },
        },
      },
    },
  });
};

export const getAllSponsorshipRequirements = async (
  sponsorshipId: string,
  prisma: any
) => {
  return prisma.sponsorshipRequirement.findMany({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
    },
    include: {
      fileType: { select: { name: true } },
    },
  });
};

export const getAllSponsorshipStudent = async (
  sponsorshipId: string,
  prisma: any
) => {
  return prisma.sponsorshipApplication.findMany({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
    },
    include: {
      student: {
        select: {
          first_name: true,
          middle_name: true,
          last_name: true,
          user_id: true,
          id: true,
        },
      },
    },
  });
};

export const getAllSponsorshipRepo = async (
  whereCondition: any,
  prisma: any,
  params: QueryParams
): Promise<GetAllSponsorshipType[]> => {

  let orderBy: any = {};
  if (params.sort) {
    orderBy['created_at'] = params.sort === 'desc' ? 'desc' : 'asc';
  }

  if (params.search && params.search != "") {
    whereCondition.name = {
      contains: params.search
    };
  }

  if (params.status) {
    whereCondition.status = params.status;
  }

  if (params.batch_number) {
    whereCondition.batch_number = params.batch_number;
  }

  if (params.academic_year_id) {
    whereCondition.academic_year_id = uuidToBinary(params.academic_year_id);
  }

  if (params.sponsor_id) {
    whereCondition.sponsor_id = uuidToBinary(params.sponsor_id);
  }

  if (params.duration_from) {
    whereCondition.duration_from = { gte: new Date(params.duration_from) };
  }

  if (params.duration_to) {
    whereCondition.duration_to = { lte: new Date(params.duration_to) };
  }

  return await prisma.sponsorship.findMany({
    where: whereCondition,
    skip: params.offset,
    take: params.limit,
    orderBy,
    include: {
      _count: { select: { sponsorshipApplication: true } },
      academicYear: {
        select: { academic_year_start: true, academic_year_end: true }
      },
      sponsor: {
        select: { id: true, first_name: true, middle_name: true, last_name: true }
      },
      coordinator: {
        select: { id: true, first_name: true, middle_name: true, last_name: true }
      },
      schools: {
        include: {
          school: { select: { id: true, school_name: true } }
        }
      },
      requirements: {
        include: {
          fileType: { select: { id: true, name: true } }
        }
      },
      sponsorshipApplication: {
        include: {
          student: {
            select: {
              id: true,
              first_name: true,
              middle_name: true,
              last_name: true,
              user_id: true
            }
          }
        }
      }
    }
  });
};

export const getAllPublicSponsorshipRepo = async (
  prisma: any,
  params: QueryParams
): Promise<{ data: any[]; total: number }> => {

  // The public landing page lists every scholarship whose sponsor is still participating
  // (is_active), open or closed for applications; each row carries an Open/Closed badge.
  // Inactive and COMPLETED (finished) scholarships are not shown.
  const whereCondition: any = {
    record_status: RecordStatus.ACTIVE,
    is_active: true,
    status: { not: sponsorship_status.COMPLETED },
  };

  if (params.search && params.search !== "") {
    whereCondition.name = { contains: params.search };
  }

  let orderBy: any = {};
  if (params.sort) {
    orderBy['created_at'] = params.sort === 'desc' ? 'desc' : 'asc';
  }

  const [data, total] = await Promise.all([
    prisma.sponsorship.findMany({
      where: whereCondition,
      skip: params.offset,
      take: params.limit,
      orderBy,
      include: {
        academicYear: {
          select: { academic_year_start: true, academic_year_end: true }
        },
        sponsor: {
          select: { id: true, first_name: true, middle_name: true, last_name: true }
        },
        schools: {
          include: {
            school: { select: { id: true, school_name: true } }
          }
        },
        requirements: {
          include: {
            fileType: { select: { id: true, name: true } }
          }
        }
      }
    }),
    prisma.sponsorship.count({ where: whereCondition })
  ]);

  return { data, total };
};

export const getSponsorshipBatchNumber = async(
  id: string,
  prisma: any
) => {
  return await prisma.sponsorship.findUnique({
    where: { id: uuidToBinary(id) },
    select: {
      batch_number: true
    }
  });
}

export const getOneSponsorshipRepo = async (
  id: string,
  prisma: any
): Promise<GetAllSponsorshipType> => {
  return await prisma.sponsorship.findUnique({
    where: { id: uuidToBinary(id) },
    include: {
      _count: { select: { sponsorshipApplication: true } },
      academicYear: {
        select: { academic_year_start: true, academic_year_end: true }
      },
      sponsor: {
        select: { id: true, first_name: true, middle_name: true, last_name: true }
      },
      coordinator: {
        select: { id: true, first_name: true, middle_name: true, last_name: true }
      },
      schools: {
        include: {
          school: { select: { id: true, school_name: true } }
        }
      },
      requirements: {
        include: {
          fileType: { select: { id: true, name: true } }
        }
      },
      sponsorshipApplication: {
        include: {
          student: {
            select: {
              id: true,
              first_name: true,
              middle_name: true,
              last_name: true,
              user_id: true
            }
          }
        }
      },
      criterion: {
        select: {
          id: true,
          sponsorship_id: true,
          criterion_category_id: true,
          name: true,
          label: true,
          data_source: true,
          formula_type: true,
          preference: true,
          requiredColumn: {
            select: {
              id: true,
              sponsorship_criterion_id: true,
              table: true,
              column: true,
            },
            where: {
              record_status: RecordStatus.ACTIVE
            }
          }
        }
      }
    }
  });
};

export const updateSponsorshipRepo = async (
  id: string,
  data: Prisma.sponsorshipUncheckedUpdateInput,
  prisma: any
): Promise<void> => {
  return await prisma.sponsorship.update({
    where: { id: uuidToBinary(id) },
    data
  });
};

export const adjustStudentEligibilityStatusRepo = async (details: UpdateStudentStatus, appId: string, prisma: any) => {
  return await prisma.sponsorshipApplication.update({
    data: details,
    where: {
      id: uuidToBinary(appId)
    }
  })
}

export const findAppId = async ( prisma: any, studentId: string, sponsorshipId: string ) => {
  const app = await prisma.sponsorshipApplication.findFirst({
    where: {
      student_id: uuidToBinary(studentId),
      sponsorship_id: uuidToBinary(sponsorshipId)
    },
    select: { id: true } // Get only the primary key
  });
  
  if (!app) {
    throw new Error("Application not found");
  }

  return app;
}

export const countNumberOfGrantee = async ( prisma: any, sponsorshipId: string ) => {
  const app = await prisma.sponsorshipApplication.count({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
      application_stage: APPLICATION_STAGE.FINAS_PROPER
    },
  });

  return app;
}

export const cancelStudentApplicationRepo = async (
  studentId: string,
  sponsorshipId: string,
  prisma: any
): Promise<void> => {
  await prisma.sponsorshipApplication.updateMany({
    where: {
      student_id: uuidToBinary(studentId),
      sponsorship_id: uuidToBinary(sponsorshipId),
    },
    data: { record_status: RecordStatus.DELETED },
  });
};

export const deleteOneSponsorshipRepo = async (id: string, prisma: any) => {
  await prisma.sponsorship.update({
    where: { id: uuidToBinary(id) },
    data: { record_status: RecordStatus.DELETED },
  });
};

export const checkIfSponsorshipExistRepo = async (
  name: string,
  batchNumber: number,
  sponsorshipId: any,
  prisma: any
): Promise<boolean> => {
  const whereCondition: any = {
    name,
    batch_number: batchNumber,
    record_status: RecordStatus.ACTIVE,
  };

  if (sponsorshipId) {
    whereCondition.id = { not: uuidToBinary(sponsorshipId) };
  }

  const data = await prisma.sponsorship.findFirst({
    where: whereCondition,
  });
  return data !== null;
};

export const generateAppIdRepo = async ( sponsorshipId: string, prisma: any ): Promise<number> => {
  const count = await prisma.sponsorshipApplication.count({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId)
    },
  }); 

  return count;
}

export const checkSponsorshipIdRepo = async (
  sponsorshipId: string,
  prisma: any
): Promise<boolean> => {
  const data = await prisma.sponsorship.findFirst({
    where: {
      id: uuidToBinary(sponsorshipId),
      record_status: RecordStatus.ACTIVE,
    },
  });
  return data === null;
};

export const doesStudentAlreadyAppliedRepo = async (
  studentId: string,
  sponsorshipId: string,
  prisma: any
): Promise<boolean> => {
  const data = await prisma.sponsorshipApplication.findFirst({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
      student_id: uuidToBinary(studentId),
      record_status: RecordStatus.ACTIVE,
    },
  });
  return data !== null;
};

export const deleteAllSponsorshipSchools = async (
  sponsorshipId: string,
  prisma: any
) => {
  await prisma.sponsorshipSchool.deleteMany({
    where: { sponsorship_id: uuidToBinary(sponsorshipId) },
  });
};

export const deleteAllSponsorshipRequirements = async (
  sponsorshipId: string,
  prisma: any
) => {
  await prisma.sponsorshipRequirement.deleteMany({
    where: { sponsorship_id: uuidToBinary(sponsorshipId) },
  });
};


export const checkBatchRepo = async (
  batchNo: number,
  sponsorshipId: string,
  prisma: PrismaClient
) => {
  const result = await prisma.sponsorship.findFirst({
    where: { id: uuidToBinary(sponsorshipId), batch_number: batchNo, record_status: RecordStatus.ACTIVE },
  });

  return !!result;
};

export const getCategoryCriterionRepo = async ( prisma: PrismaClient ) : Promise<CriterionCategoryWithCriterion[]> => {
  return await prisma.criterionCategory.findMany(
    { 
      select: { id: true, name: true, criterion: { select: { id: true, name: true}}},
      where: {record_status: RecordStatus.ACTIVE}
    } 
  );
}

export const checkCriterionCategoryIdRepo = async (
  criterionCategoryId: string,
  prisma: PrismaClient
): Promise<boolean> => {
  const data = await prisma.criterionCategory.findFirst({
    where: {
      id: uuidToBinary(criterionCategoryId),
      record_status: RecordStatus.ACTIVE,
    },
  });
  return data === null;
};


export const createSponsorshipCriterionRepo = async (
  convertedData: Prisma.sponsorshipCriterionUncheckedCreateInput,
  prisma: PrismaClient
): Promise<sponsorshipCriterion> => {

  return await prisma.sponsorshipCriterion.create({
    data: convertedData
  });
}
export const getAllSponsorshipCriterionRepo = async ( sponsorshipId: string, prisma: PrismaClient ): Promise<sponsorshipCriterion[]> => {
  return await prisma.sponsorshipCriterion.findMany(
    { where: 
      { sponsorship_id: uuidToBinary( sponsorshipId), 
        record_status: RecordStatus.ACTIVE
      }
    });
}

export const createManyRequiredColumnRepo = async (
  data: Prisma.criterionRequiredColumnUncheckedCreateInput[],
  prisma: PrismaClient
): Promise<void> => {
  await prisma.criterionRequiredColumn.createMany({ data: data });
}

export const saveBulkPairwiseCriteriaRepo = async (
  data: Prisma.sponsorshipCriteriaPairwiseUncheckedCreateInput[],
  prisma: PrismaClient
): Promise<void> => {
  await prisma.sponsorshipCriteriaPairwise.createMany({data});
}

export const deleteManySponsorshipCriterionRepo = async (
  ids: string[],
  prisma: PrismaClient
): Promise<void> => {
  await prisma.sponsorshipCriterion.updateMany({
    where: { id: { in: ids.map(uuidToBinary) }, },
    data: { record_status: RecordStatus.DELETED },
  });
}

export const updateSponsorshipCriterionRepo = async (
  convertedData: Prisma.sponsorshipCriterionUncheckedCreateInput,
  id: string,
  prisma: PrismaClient
): Promise<sponsorshipCriterion> => {

  return await prisma.sponsorshipCriterion.update({
    where: { id: uuidToBinary(id)},
    data: convertedData
  });
}

export const getAllRequiredColumnRepo = async ( 
  sponCritId: string, prisma: PrismaClient
): Promise<criterionRequiredColumn[]> => {
  return await prisma.criterionRequiredColumn.findMany({
    where: {sponsorship_criterion_id: uuidToBinary( sponCritId ), record_status: RecordStatus.ACTIVE}
  })
}

export const updateRequiredColumnRepo = async (
  data: Prisma.criterionRequiredColumnUncheckedCreateInput,
  id: string,
  prisma: PrismaClient
): Promise<void> => {
  await prisma.criterionRequiredColumn.update({ where: { id: uuidToBinary(id)},data: data });
}

export const deleteManyRequiredColumnRepo = async( 
  ids: string[],
  prisma: PrismaClient
): Promise<void> => {
  await prisma.criterionRequiredColumn.updateMany({ where: {id: { in: ids.map(uuidToBinary) },}, data: {record_status: RecordStatus.DELETED}});
}

export const getAllCriterionPairwiseRepo = async (sponsorshipId: string, prisma: PrismaClient): Promise<sponsorshipCriteriaPairwise[]> => {
  return await prisma.sponsorshipCriteriaPairwise.findMany({ where: { sponsorship_id: uuidToBinary(sponsorshipId),record_status: RecordStatus.ACTIVE}})
}

export const updatePairwiseCriteriaRepo = async (
  data: Prisma.sponsorshipCriteriaPairwiseUncheckedCreateInput,
  id: string,
  prisma: PrismaClient
): Promise<void> => {
  await prisma.sponsorshipCriteriaPairwise.update({ where: {id: uuidToBinary(id)}, data: data});
}

export const deleteManySponsorshipPairwiseCriterion = async( 
  ids: string[],
  prisma: PrismaClient
): Promise<void> => {
  await prisma.sponsorshipCriteriaPairwise.updateMany({ where: {id: { in: ids.map(uuidToBinary) },}, data: {record_status: RecordStatus.DELETED}});
}

export const getSponsorshipCriterionRepo = async ( sponsorshipId: string, prisma: PrismaClient ): Promise<SponsorshipCriterionModel[]> => {
  return await prisma.sponsorshipCriterion.findMany({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
      record_status: RecordStatus.ACTIVE
    },
    select: {
      id: true,
      sponsorship_id: true,
      criterion_category_id: true,
      name: true,
      label: true,
      data_source: true,
      formula_type: true,
      preference: true,
      requiredColumn: {
        select: {
          id: true,
          sponsorship_criterion_id: true,
          table: true,
          column: true,
        },
        where: {
          record_status: RecordStatus.ACTIVE
        }
      }
    }
  });
}

export const getAllSponsorshipCriterionPairwiseRepo = async( sponsorshipId: string, prisma: PrismaClient ): Promise<SponsorshipCriteriaPairwise[]> => {
  return await prisma.sponsorshipCriteriaPairwise.findMany({
    where: {
      sponsorship_id: uuidToBinary(sponsorshipId),
      record_status: RecordStatus.ACTIVE
    },
    select: {
      id: true,
      sponsorship_id: true,
      sponsorship_criterion_id_a: true,
      sponsorship_criterion_name_a: true,
      sponsorship_criterion_id_b: true,
      sponsorship_criterion_name_b: true, 
      value: true
    }
  });
}

export const createBulkCustomInput = async ( data: Prisma.customInputCriterionUncheckedCreateInput[],prisma: PrismaClient ): Promise<void> => {
  await prisma.customInputCriterion.createMany({ data })
}

export const updateCustomInput = async ( 
  data: Prisma.customInputCriterionUncheckedCreateInput,
  studentId: string,
  sponsorshipCriterionId: string,
  sponsorshipId: string,
  prisma: PrismaClient,
): Promise<void> => {
  await prisma.customInputCriterion.update({ data: data, 
    where: {
      student_id_sponsorship_criterion_id_sponsorship_id: {
        student_id: uuidToBinary(studentId),
        sponsorship_criterion_id: uuidToBinary(sponsorshipCriterionId),
        sponsorship_id: uuidToBinary(sponsorshipId)
      }
    } 
  })
}

export const getUniqueCustomInput = async ( 
  studentId: string,
  sponsorshipCriterionId: string,
  sponsorshipId: string,
  prisma: PrismaClient,
): Promise<customInputCriterion> => {
  return await prisma.customInputCriterion.findUnique({
    where: {
      student_id_sponsorship_criterion_id_sponsorship_id: {
        student_id: uuidToBinary(studentId),
        sponsorship_criterion_id: uuidToBinary(sponsorshipCriterionId),
        sponsorship_id: uuidToBinary(sponsorshipId)
      }
    }
  })
}

export const getCustomInputRepo = async ( 
  sponsorshipCriterionId: string = "",
  sponsorshipId: string = "",
  studentId: string = "",
  params: QueryParams = null,
  prisma: PrismaClient,
): Promise<customInputCriterion[]> => {

  let whereCondition: any = { record_status: RecordStatus.ACTIVE };
  let orderBy: { created_at?: 'asc' | 'desc' } = { created_at: 'desc' };
  let skip: number = 0;
  let limit: number = 50;

  if(params !== null) {
    if (params.sort) {
      orderBy['created_at'] = params.sort === 'desc' ? 'desc' : 'asc';
    }
    skip = params.offset;
    limit = params.limit;
  }

  if(sponsorshipCriterionId !== "") {
    whereCondition.sponsorship_criterion_id = uuidToBinary(sponsorshipCriterionId);
  }

  if(sponsorshipId !== "") {
    whereCondition.sponsorship_id = uuidToBinary(sponsorshipId);
  }

  if(studentId !== "") {
    whereCondition.student_id = uuidToBinary(studentId);
  }

  return await prisma.customInputCriterion.findMany({
    where: whereCondition,
    skip: skip,
    take: limit,
    orderBy,
  })
}

export const checkSponsorshipCriterionCategoryIdRepo = async (
  criterionCategoryId: string,
  prisma: PrismaClient
): Promise<boolean> => {
  const data = await prisma.sponsorshipCriterion.findFirst({
    where: {
      id: uuidToBinary(criterionCategoryId),
      record_status: RecordStatus.ACTIVE,
    },
  });
  return data === null;
};

export const getPairwiseMatrixRepo = async (
  sponsorshipId: string,
  prisma: PrismaClient
): Promise<PairwiseMatrixEntry[]> => {
  return prisma.sponsorshipCriteriaPairwise.findMany(
    { 
      where: { sponsorship_id: uuidToBinary(sponsorshipId), record_status: RecordStatus.ACTIVE},
      select: {
        sponsorship_criterion_id_a: true,
        sponsorship_criterion_id_b: true,
        sponsorship_criterion_name_a: true,
        sponsorship_criterion_name_b: true,
        value: true,
        criterion_a: {select: {
          id: true,
          name: true,
          label: true,
          data_source: true,
          formula_type: true,
          preference: true
        }},
        criterion_b: {select: {
          id: true,
          name: true,
          label: true,
          data_source: true,
          formula_type: true,
          preference: true
        }}
      }
    }
  );
}

export const getQualifiedApplicants = async (
  sponsorshipId: string,
  prisma: PrismaClient
): Promise<QualifiedApplicants[]> => {
  return prisma.sponsorshipApplication.findMany(
    {
      where: {
        sponsorship_id: uuidToBinary(sponsorshipId),
        application_stage: APPLICATION_STAGE.RANKING_SELECTION,
        application_status: APPLICATION_STATUS.PENDING_RANKING_SELECTION,
        record_status: RecordStatus.ACTIVE
      },
      select: {
        app_id: true,
        student: {
          select: {
            first_name: true,
            middle_name: true,
            last_name: true
          }
        },
        student_id: true,
        interview_status: true,
        exam_status: true
      }
    }
  )
}

export const getRequiredColumn = async (
  criterionId: string,
  prisma: PrismaClient
): Promise<criterionRequiredColumn[]> => {
  return prisma.criterionRequiredColumn.findMany({
    where: {
      sponsorship_criterion_id: uuidToBinary(criterionId),
      record_status: RecordStatus.ACTIVE
    },
  })
}


export const getColumnData = async (
  tableName: string,
  columnName: string,
  studentId: string,
  prisma: PrismaClient
): Promise<number> => {
  const tableClient = (prisma as any)[tableName] as {
    findUnique: (opts: any) => Promise<Record<string, any> | null>;
  };

  const record = await tableClient.findUnique({
    where: { id: uuidToBinary(studentId) },  
    select: { [columnName]: true },
  });

  if (!record) return 0;
  return record[columnName]
}

export const getCriterionCustomInputValue = async ( 
  criterionId: string, 
  studentId: string, 
  prisma: PrismaClient): Promise<number> => {
  
    const result = await prisma.customInputCriterion.findFirst({
      where: {
        sponsorship_criterion_id: uuidToBinary(criterionId),
        student_id: uuidToBinary(studentId)
      },
      select: {
        value: true
      }
    })
    return result?.value != null ? Number(result.value) : 0;
}

export const getAllApplicantsByStageRepo = async (
  params: QueryParams,
  prisma: PrismaClient
): Promise<GetAllApplicantsByStageResult> => {

  const whereCondition: any = {
    record_status: RecordStatus.ACTIVE,
    application_stage: params.applicationStage,
  };

  if (params.applicationStatus) {
    whereCondition.application_status = params.applicationStatus;
  }

  if (params.sponsorshipId) {
    whereCondition.sponsorship_id = uuidToBinary(params.sponsorshipId);
  }

  if (params.search && params.search !== '') {
    whereCondition.sponsorship = {
      name: { contains: params.search }
    };
  }

  const orderBy: any = {};
  if (params.sort) {
    orderBy['created_at'] = params.sort === 'desc' ? 'desc' : 'asc';
  }

  const skip = params.offset ?? 0;
  const limit = params.limit ?? 50;

  const [data, totalCount] = await Promise.all([
    prisma.sponsorshipApplication.findMany({
      where: whereCondition,
      select: {
        id: true,
        app_id: true,
        student_id: true,
        sponsorship_id: true,
        application_stage: true,
        application_status: true,
        application_date: true,
        student: {
          select: {
            first_name: true,
            middle_name: true,
            last_name: true,
            sex: true,
            college_year_level: true,
            college_program_name: true,
            permanent_citynum: {
              select: {
                citymun_desc: true
              }
            }
          }
        },
        sponsorship: {
          select: {
            name: true
          }
        }
      },
      skip,
      take: limit,
      orderBy
    }),
    prisma.sponsorshipApplication.count({
      where: whereCondition
    })
  ]);

  return {
    data,
    totalCount
  };
};

/**
 * Ids of sponsorships currently accepting applications: active (sponsor still participating),
 * status OPEN and application slots remaining. "Slots" uses the same rule as the apply endpoint's checkRemainingSlot (applicants
 * at the APPLICATION_LIST stage, capped by `slot`), so a sponsorship listed as open is one a
 * student can actually apply to. `where` narrows the candidates (e.g. by coordinator or id).
 */
export const findOpenSponsorshipIdsRepo = async (
  prisma: any,
  where: any = {}
): Promise<Uint8Array[]> => {
  const candidates: { id: Uint8Array; slot: number }[] = await prisma.sponsorship.findMany({
    where: { ...where, is_active: true, status: sponsorship_status.OPEN, record_status: RecordStatus.ACTIVE },
    select: { id: true, slot: true },
  });
  if (candidates.length === 0) return [];

  const counts: { sponsorship_id: Uint8Array; _count: { _all: number } }[] =
    await prisma.sponsorshipApplication.groupBy({
      by: ["sponsorship_id"],
      where: {
        sponsorship_id: { in: candidates.map((c) => c.id) },
        application_stage: APPLICATION_STAGE.APPLICATION_LIST,
      },
      _count: { _all: true },
    });
  const usedById = new Map(counts.map((c) => [binaryToUuid(c.sponsorship_id), c._count._all]));

  return candidates
    .filter((c) => (usedById.get(binaryToUuid(c.id)) ?? 0) < c.slot)
    .map((c) => c.id);
};

export const updateSponsorshipStatusRepo = async (
  sponsorshipId: string,
  status: sponsorship_status,
  userId: string,
  prisma: any
) => {
  return await prisma.sponsorship.update({
    where: { id: uuidToBinary(sponsorshipId) },
    data: { status, updated_by: uuidToBinary(userId) },
    select: { id: true, status: true },
  });
};

export const updateSponsorshipActiveRepo = async (
  sponsorshipId: string,
  isActive: boolean,
  userId: string,
  prisma: any
) => {
  return await prisma.sponsorship.update({
    where: { id: uuidToBinary(sponsorshipId) },
    data: { is_active: isActive, updated_by: uuidToBinary(userId) },
    select: { id: true, is_active: true },
  });
};

/** What the eligibility check needs to know about a student: school, declaration, applications. */
export const getEligibilityStudentRepo = async (studentId: string, prisma: any) => {
  const [student, applications] = await Promise.all([
    prisma.student.findFirst({
      where: { id: uuidToBinary(studentId), record_status: RecordStatus.ACTIVE },
      select: { college_school_id: true, has_external_scholarship: true },
    }),
    prisma.sponsorshipApplication.findMany({
      where: { student_id: uuidToBinary(studentId), record_status: RecordStatus.ACTIVE },
      select: { sponsorship_id: true, application_status: true },
    }),
  ]);
  return { student, applications };
};

export const getEligibilitySponsorshipRepo = async (sponsorshipId: string, prisma: any) => {
  return await prisma.sponsorship.findFirst({
    where: { id: uuidToBinary(sponsorshipId), record_status: RecordStatus.ACTIVE },
    select: { id: true, allow_existing_scholarship: true, schools: { select: { school_id: true } } },
  });
};

/** Saves a ranking snapshot and makes it the sponsorship's only active one. Run inside a transaction. */
export const createRankingResultRepo = async (
  prisma: any,
  data: {
    sponsorshipId: string;
    criteria: unknown;
    consistencyRatio: number;
    lambdaMax: number;
    finalizedBy: string;
    entries: {
      studentId: string; appId: string | null; studentName: string; rank: number;
      score: number; sPlus: number; sMinus: number; breakdown: unknown;
    }[];
  }
) => {
  await prisma.rankingResult.updateMany({
    where: { sponsorship_id: uuidToBinary(data.sponsorshipId), is_active: true },
    data: { is_active: false },
  });
  return await prisma.rankingResult.create({
    data: {
      sponsorship_id: uuidToBinary(data.sponsorshipId),
      criteria: data.criteria,
      consistency_ratio: data.consistencyRatio,
      lambda_max: data.lambdaMax,
      finalized_by: uuidToBinary(data.finalizedBy),
      entries: {
        create: data.entries.map((e) => ({
          student_id: uuidToBinary(e.studentId),
          app_id: e.appId,
          student_name: e.studentName,
          rank: e.rank,
          score: e.score,
          s_plus: e.sPlus,
          s_minus: e.sMinus,
          breakdown: e.breakdown,
        })),
      },
    },
    include: { entries: { orderBy: { rank: "asc" } } },
  });
};

export const getActiveRankingResultRepo = async (sponsorshipId: string, prisma: any) => {
  return await prisma.rankingResult.findFirst({
    where: { sponsorship_id: uuidToBinary(sponsorshipId), is_active: true },
    include: { entries: { orderBy: { rank: "asc" } } },
  });
};

/** True when the sponsorship's active ranking includes this student. */
export const isStudentInActiveRankingRepo = async (sponsorshipId: string, studentId: string, prisma: any) => {
  const entry = await prisma.rankingResultEntry.findFirst({
    where: {
      student_id: uuidToBinary(studentId),
      rankingResult: { sponsorship_id: uuidToBinary(sponsorshipId), is_active: true },
    },
    select: { id: true },
  });
  return entry !== null;
};
