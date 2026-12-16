-- Match the library_web collation when joining orders to account/room identifiers.
-- MySQL 8 may choose utf8mb4_0900_ai_ci for a table with an explicit charset.
SET @m3_align_collation = IF(
    EXISTS(SELECT 1 FROM information_schema.tables
           WHERE table_schema = DATABASE() AND table_name = 'm3_work_order'
             AND table_collation <> 'utf8mb4_unicode_ci'),
    'ALTER TABLE m3_work_order CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
    'SELECT 1'
);
PREPARE m3_align FROM @m3_align_collation;
EXECUTE m3_align;
DEALLOCATE PREPARE m3_align;
