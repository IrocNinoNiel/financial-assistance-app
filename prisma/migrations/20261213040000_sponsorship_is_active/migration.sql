-- Setup Manager "Active" toggle: whether the sponsor is still participating.
-- Inactive sponsorships are hidden from the public landing page and closed for applications.
-- Every existing sponsorship stays active.

-- AlterTable
ALTER TABLE `sponsorships` ADD COLUMN `is_active` BOOLEAN NOT NULL DEFAULT true;
