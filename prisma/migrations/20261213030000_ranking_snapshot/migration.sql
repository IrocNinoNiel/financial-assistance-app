-- Frozen ranking results. "Finalize ranking" saves the AHP weights, consistency and every
-- applicant's TOPSIS breakdown, so the selection can be reproduced and audited later even
-- if student data or criteria change. Re-finalizing keeps history: only one result per
-- sponsorship is active.

-- CreateTable
CREATE TABLE `ranking_results` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `sponsorship_id` BINARY(16) NOT NULL,
    `criteria` JSON NOT NULL,
    `consistency_ratio` DOUBLE NOT NULL,
    `lambda_max` DOUBLE NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `finalized_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finalized_by` BINARY(16) NOT NULL,

    INDEX `ranking_results_sponsorship_id_is_active_idx`(`sponsorship_id`, `is_active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ranking_result_entries` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `ranking_result_id` BINARY(16) NOT NULL,
    `student_id` BINARY(16) NOT NULL,
    `app_id` VARCHAR(255) NULL,
    `student_name` VARCHAR(255) NOT NULL,
    `rank` INTEGER NOT NULL,
    `score` DOUBLE NOT NULL,
    `s_plus` DOUBLE NOT NULL,
    `s_minus` DOUBLE NOT NULL,
    `breakdown` JSON NOT NULL,

    INDEX `ranking_result_entries_ranking_result_id_idx`(`ranking_result_id`),
    INDEX `ranking_result_entries_student_id_idx`(`student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ranking_results` ADD CONSTRAINT `ranking_results_sponsorship_id_fkey` FOREIGN KEY (`sponsorship_id`) REFERENCES `sponsorships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ranking_result_entries` ADD CONSTRAINT `ranking_result_entries_ranking_result_id_fkey` FOREIGN KEY (`ranking_result_id`) REFERENCES `ranking_results`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
