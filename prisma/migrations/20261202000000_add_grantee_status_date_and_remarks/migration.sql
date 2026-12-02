-- Record the effective date and remarks of a grantee's post-award lifecycle
-- change (DELISTED/GRADUATED) separately from `remarks`, which holds stage notes.
-- AlterTable
ALTER TABLE `sponsorshipapplications`
    ADD COLUMN `status_changed_at` DATETIME(3) NULL,
    ADD COLUMN `status_remarks` TEXT NULL;

-- Backfill existing grantees. updated_at is the best available approximation of
-- when the status changed. Delisting used to write its remarks to `remarks`.
UPDATE `sponsorshipapplications`
    SET `status_changed_at` = `updated_at`
    WHERE `application_status` IN ('DELISTED', 'GRADUATED');

UPDATE `sponsorshipapplications`
    SET `status_remarks` = `remarks`
    WHERE `application_status` = 'DELISTED';
