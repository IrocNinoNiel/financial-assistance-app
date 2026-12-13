-- Sponsorship status becomes a fixed list the coordinator controls:
--   OPEN       accepting applications
--   CLOSED     applications closed (manually, or legacy 'full')
--   COMPLETED  scholarship finished
-- Until now every sponsorship was written as 'active' and nothing changed it.

-- Map legacy free-text values first, so the column change cannot fail on them.
UPDATE `sponsorships`
    SET `status` = CASE LOWER(TRIM(`status`))
        WHEN 'active'    THEN 'OPEN'
        WHEN 'open'      THEN 'OPEN'
        WHEN 'completed' THEN 'COMPLETED'
        ELSE 'CLOSED'
    END;

-- AlterTable
ALTER TABLE `sponsorships`
    MODIFY `status` ENUM('OPEN', 'CLOSED', 'COMPLETED') NOT NULL DEFAULT 'OPEN';
