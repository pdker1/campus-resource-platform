-- Run through WorkflowSchemaInitializer, which checks the existing structure first.
-- Existing orders remain LEGACY; no invented worker, timestamp, deadline or escalation.

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='flow_version')=0,'ALTER TABLE workflow_repair_order ADD COLUMN flow_version VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT ''LEGACY''','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assignee_account_id')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assignee_account_id BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assignee_name')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assignee_name VARCHAR(100) NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assigned_by_account_id')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assigned_by_account_id BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assigned_by_name')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assigned_by_name VARCHAR(100) NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assigned_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assigned_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='assignment_version')=0,'ALTER TABLE workflow_repair_order ADD COLUMN assignment_version BIGINT NOT NULL DEFAULT 0','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='deadline_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN deadline_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='started_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN started_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='completed_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN completed_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='accepted_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN accepted_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='escalated_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN escalated_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='escalation_recorded_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN escalation_recorded_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='rating')=0,'ALTER TABLE workflow_repair_order ADD COLUMN rating TINYINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='evaluation_comment')=0,'ALTER TABLE workflow_repair_order ADD COLUMN evaluation_comment VARCHAR(500) NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='workflow_repair_order' AND column_name='evaluated_at')=0,'ALTER TABLE workflow_repair_order ADD COLUMN evaluated_at BIGINT NULL','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

CREATE TABLE IF NOT EXISTS workflow_repair_event (
  id BIGINT NOT NULL AUTO_INCREMENT,
  work_order_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_account_id BIGINT NULL,
  actor_name VARCHAR(100) NOT NULL,
  result_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  comment VARCHAR(500) NOT NULL DEFAULT '',
  occurred_at BIGINT NOT NULL,
  recorded_at BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_workflow_repair_event (work_order_id,event_key),
  CONSTRAINT ck_workflow_repair_event_type CHECK (event_type IN ('CREATED','ASSIGNMENT','START_REQUESTED','COMPLETION','ACCEPTANCE_REQUESTED','M1_CONFIRMED','ESCALATION','EVALUATION'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Atomic CHECK replacement retains the original constraint if ALTER fails.
SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.check_constraints WHERE constraint_schema=DATABASE() AND constraint_name='ck_workflow_repair_status' AND LOWER(check_clause) LIKE '%assigned%')=0, 'ALTER TABLE workflow_repair_order DROP CHECK ck_workflow_repair_status, ADD CONSTRAINT ck_workflow_repair_status CHECK (status IN (''CREATED'',''ASSIGNED'',''IN_REPAIR'',''AWAITING_ACCEPTANCE'',''ACCEPTED''))','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.check_constraints WHERE constraint_schema=DATABASE() AND constraint_name='ck_workflow_repair_flow')=0,'ALTER TABLE workflow_repair_order ADD CONSTRAINT ck_workflow_repair_flow CHECK (flow_version IN (''LEGACY'',''DISPATCH_V1''))','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;

SET @repair_ddl = IF((SELECT COUNT(*) FROM information_schema.check_constraints WHERE constraint_schema=DATABASE() AND constraint_name='ck_workflow_repair_rating')=0,'ALTER TABLE workflow_repair_order ADD CONSTRAINT ck_workflow_repair_rating CHECK ((rating IS NULL AND evaluated_at IS NULL AND evaluation_comment IS NULL) OR (rating IS NOT NULL AND rating BETWEEN 1 AND 5 AND evaluated_at IS NOT NULL AND evaluation_comment IS NOT NULL AND status=''ACCEPTED''))','SELECT 1');
PREPARE repair_stmt FROM @repair_ddl;
EXECUTE repair_stmt;
DEALLOCATE PREPARE repair_stmt;
