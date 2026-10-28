-- Additive and repeatable; preserve all existing accounts and reservations.
SET @department_migration_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='web_account')
  AND NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='web_account' AND column_name='department'),
  'ALTER TABLE web_account ADD COLUMN department VARCHAR(60) NOT NULL DEFAULT ''''',
  'SELECT 1'
);
PREPARE department_migration FROM @department_migration_sql;
EXECUTE department_migration;
DEALLOCATE PREPARE department_migration;
