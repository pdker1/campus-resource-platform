-- Preserve unknown attendance on legacy records. Each ALTER is independently restartable.
SET @m2_sql = IF(EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
  AND table_name='workflow_classroom_application' AND column_name='attendee_count'),
  'SELECT 1',
  'ALTER TABLE workflow_classroom_application ADD COLUMN attendee_count INT NULL,
   ADD CONSTRAINT ck_classroom_attendees CHECK (attendee_count IS NULL OR attendee_count > 0),
   DROP CHECK ck_classroom_application_status,
   ADD CONSTRAINT ck_classroom_application_status CHECK (status IN (''PENDING_INITIAL'',''PENDING_FINAL'',''CONFIRMING'',''APPROVED'',''REJECTED'',''EXPIRED'',''COMPLETED'',''WITHDRAWN''))');
PREPARE m2_stmt FROM @m2_sql;
EXECUTE m2_stmt;
DEALLOCATE PREPARE m2_stmt;

SET @m2_sql = IF(EXISTS(SELECT 1 FROM information_schema.check_constraints WHERE constraint_schema=DATABASE()
  AND constraint_name='ck_classroom_event_type' AND check_clause LIKE '%WITHDRAWN%'),
  'SELECT 1',
  'ALTER TABLE workflow_classroom_event DROP CHECK ck_classroom_event_type,
   ADD CONSTRAINT ck_classroom_event_type CHECK (event_type IN (''SUBMITTED'',''INITIAL_REVIEW'',''FINAL_REVIEW'',''M1_CONFIRMED'',''EXPIRED'',''REJECTED'',''COMPLETED'',''WITHDRAWN''))');
PREPARE m2_stmt FROM @m2_sql;
EXECUTE m2_stmt;
DEALLOCATE PREPARE m2_stmt;
