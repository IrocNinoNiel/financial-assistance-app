-- Per-sponsorship rule: may a student who already holds a scholarship apply?
-- Defaults to true so existing sponsorships keep accepting everyone.
-- AlterTable
ALTER TABLE `sponsorships`
    ADD COLUMN `allow_existing_scholarship` BOOLEAN NOT NULL DEFAULT true;

-- Student's own declaration of a scholarship from outside FINAS. NULL means the
-- student has not answered yet; an answer is required before applying.
-- AlterTable
ALTER TABLE `students`
    ADD COLUMN `has_external_scholarship` BOOLEAN NULL,
    ADD COLUMN `external_scholarship_name` VARCHAR(255) NULL;
