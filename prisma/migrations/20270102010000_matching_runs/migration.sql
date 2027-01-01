-- AlterTable
ALTER TABLE `sponsorshipapplications` MODIFY `application_status` ENUM('PENDING_POOLING', 'FOLLOW_UP', 'COMPLETE', 'REJECTED', 'PENDING_APPLICATION_LIST', 'PENDING_RANKING_SELECTION', 'RANKED', 'NOT_QUALIFIED', 'AWARDED', 'DELISTED', 'GRADUATED', 'DECLINED') NOT NULL;

-- CreateTable
CREATE TABLE `matching_runs` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `name` VARCHAR(255) NOT NULL,
    `method` ENUM('PRIORITY_GREEDY') NOT NULL DEFAULT 'PRIORITY_GREEDY',
    `status` ENUM('DRAFT', 'CONFIRMED', 'CLOSED', 'DISCARDED') NOT NULL DEFAULT 'DRAFT',
    `academic_year_id` BINARY(16) NOT NULL,
    `created_by` BINARY(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `confirmed_by` BINARY(16) NULL,
    `confirmed_at` DATETIME(3) NULL,

    INDEX `matching_runs_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `matching_run_grants` (
    `run_id` BINARY(16) NOT NULL,
    `sponsorship_id` BINARY(16) NOT NULL,
    `ranking_result_id` BINARY(16) NOT NULL,
    `seats` INTEGER NOT NULL,
    `allowance` DECIMAL(65, 30) NOT NULL,
    `budget` DECIMAL(65, 30) NOT NULL,

    PRIMARY KEY (`run_id`, `sponsorship_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `matching_results` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `run_id` BINARY(16) NOT NULL,
    `sponsorship_id` BINARY(16) NOT NULL,
    `student_id` BINARY(16) NOT NULL,
    `application_id` BINARY(16) NULL,
    `app_id` VARCHAR(255) NULL,
    `student_name` VARCHAR(255) NOT NULL,
    `rank` INTEGER NULL,
    `score` DOUBLE NULL,
    `outcome` ENUM('AWARDED', 'WAITLISTED', 'CONFLICT_SKIPPED', 'INELIGIBLE', 'EXCLUDED', 'DECLINED') NOT NULL,
    `waitlist_position` INTEGER NULL,
    `tie_broken` BOOLEAN NOT NULL DEFAULT false,
    `is_replacement` BOOLEAN NOT NULL DEFAULT false,
    `reasons` JSON NULL,
    `remarks` TEXT NULL,

    INDEX `matching_results_student_id_idx`(`student_id`),
    UNIQUE INDEX `matching_results_run_id_sponsorship_id_student_id_key`(`run_id`, `sponsorship_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `matching_overrides` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `run_id` BINARY(16) NOT NULL,
    `sponsorship_id` BINARY(16) NOT NULL,
    `student_id` BINARY(16) NOT NULL,
    `reason` TEXT NOT NULL,
    `created_by` BINARY(16) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `matching_overrides_run_id_sponsorship_id_student_id_key`(`run_id`, `sponsorship_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `matching_run_grants` ADD CONSTRAINT `matching_run_grants_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `matching_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `matching_run_grants` ADD CONSTRAINT `matching_run_grants_sponsorship_id_fkey` FOREIGN KEY (`sponsorship_id`) REFERENCES `sponsorships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `matching_results` ADD CONSTRAINT `matching_results_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `matching_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `matching_results` ADD CONSTRAINT `matching_results_sponsorship_id_fkey` FOREIGN KEY (`sponsorship_id`) REFERENCES `sponsorships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `matching_overrides` ADD CONSTRAINT `matching_overrides_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `matching_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

