-- GWA is split by scale, because the two point in opposite directions:
--   shs_gwa      Senior High, 75-100, higher is better (ranking preference MAX)
--   college_gwa  College, 1.0-5.0, lower is better (ranking preference MIN)
-- The existing `gwa` column was validated 1-5, so it holds college GWA: rename it.

-- AlterTable
ALTER TABLE `students`
    RENAME COLUMN `gwa` TO `college_gwa`,
    ADD COLUMN `shs_gwa` FLOAT NULL;

-- Ranking criteria read student columns by name: repoint saved criteria at the
-- renamed column and give them the preference that matches its scale.
UPDATE `criterionRequiredColumn`
    SET `column` = 'college_gwa'
    WHERE `table` = 'student' AND `column` = 'gwa';

UPDATE `sponsorshipCriterion` c
    JOIN `criterionRequiredColumn` r ON r.`sponsorship_criterion_id` = c.`id`
    SET c.`preference` = 'MIN'
    WHERE r.`table` = 'student' AND r.`column` = 'college_gwa';
