-- AlterTable
ALTER TABLE `sponsorships` ADD COLUMN `max_college_gwa` DOUBLE NULL,
    ADD COLUMN `max_family_income` DOUBLE NULL,
    ADD COLUMN `min_shs_gwa` DOUBLE NULL;

-- CreateTable
CREATE TABLE `sponsorshipCitymuns` (
    `sponsorship_id` BINARY(16) NOT NULL,
    `citymun_id` INTEGER NOT NULL,

    PRIMARY KEY (`sponsorship_id`, `citymun_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ranking_result_exclusions` (
    `id` BINARY(16) NOT NULL DEFAULT (UUID_TO_BIN(UUID())),
    `ranking_result_id` BINARY(16) NOT NULL,
    `student_id` BINARY(16) NOT NULL,
    `app_id` VARCHAR(255) NULL,
    `student_name` VARCHAR(255) NOT NULL,
    `reasons` JSON NOT NULL,

    INDEX `ranking_result_exclusions_ranking_result_id_idx`(`ranking_result_id`),
    INDEX `ranking_result_exclusions_student_id_idx`(`student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sponsorshipCitymuns` ADD CONSTRAINT `sponsorshipCitymuns_sponsorship_id_fkey` FOREIGN KEY (`sponsorship_id`) REFERENCES `sponsorships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sponsorshipCitymuns` ADD CONSTRAINT `sponsorshipCitymuns_citymun_id_fkey` FOREIGN KEY (`citymun_id`) REFERENCES `citymuns`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ranking_result_exclusions` ADD CONSTRAINT `ranking_result_exclusions_ranking_result_id_fkey` FOREIGN KEY (`ranking_result_id`) REFERENCES `ranking_results`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

