-- M2 M1-side incremental schema; select an explicit initialized target.
SET NAMES utf8mb4;
SET time_zone='+00:00';
SET @classroom_column_exists=(SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='study_room' AND COLUMN_NAME='classroom_booking_enabled');
SET @classroom_column_sql=IF(@classroom_column_exists=0,'ALTER TABLE study_room ADD COLUMN classroom_booking_enabled TINYINT NOT NULL DEFAULT 0, ADD CONSTRAINT ck_study_room_classroom CHECK(classroom_booking_enabled IN (0,1))','DO 0');
PREPARE classroom_column_statement FROM @classroom_column_sql;
EXECUTE classroom_column_statement;
DEALLOCATE PREPARE classroom_column_statement;

-- M2 applicant entitlement is separate from management roles and student qualification.
CREATE TABLE IF NOT EXISTS classroom_applicant (
 id BIGINT NOT NULL AUTO_INCREMENT,
 account_id BIGINT NOT NULL,
 eligible TINYINT NOT NULL DEFAULT 0,
 version BIGINT NOT NULL DEFAULT 0,
 updated_by BIGINT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 PRIMARY KEY(id), UNIQUE KEY uk_classroom_applicant_account(account_id),
 CONSTRAINT ck_classroom_applicant_eligible CHECK(eligible IN (0,1)),
 CONSTRAINT ck_classroom_applicant_version CHECK(version>=0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='整教室申请资格，独立于管理角色';
CREATE TABLE IF NOT EXISTS classroom_booking_source (
 id BIGINT NOT NULL AUTO_INCREMENT,
 study_room_id BIGINT NOT NULL,
 application_id VARCHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
 source_module VARCHAR(8) COLLATE utf8mb4_0900_bin NOT NULL,
 state VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL,
 applicant_account_id BIGINT NULL,
 initial_reviewer_account_id BIGINT NULL,
 final_reviewer_account_id BIGINT NULL,
 start_at DATETIME(3) NULL,
 end_at DATETIME(3) NULL,
 submitted_at DATETIME(3) NULL,
 deadline_at DATETIME(3) NULL,
 effective_at DATETIME(3) NULL,
 released_at DATETIME(3) NULL,
 request_hash CHAR(64) COLLATE utf8mb4_0900_bin NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 PRIMARY KEY(id), UNIQUE KEY uk_classroom_booking_application(application_id),
 KEY idx_classroom_booking_interval(study_room_id,state,start_at,end_at),
 CONSTRAINT ck_classroom_booking_module CHECK(source_module='M2'),
 CONSTRAINT ck_classroom_booking_state CHECK((state='ACTIVE' AND released_at IS NULL AND request_hash IS NOT NULL) OR (state='RELEASED' AND released_at IS NOT NULL)),
 CONSTRAINT ck_classroom_booking_payload CHECK((request_hash IS NULL AND applicant_account_id IS NULL AND initial_reviewer_account_id IS NULL AND final_reviewer_account_id IS NULL AND start_at IS NULL AND end_at IS NULL AND submitted_at IS NULL AND deadline_at IS NULL AND effective_at IS NULL) OR (request_hash IS NOT NULL AND applicant_account_id IS NOT NULL AND initial_reviewer_account_id IS NOT NULL AND final_reviewer_account_id IS NOT NULL AND start_at IS NOT NULL AND end_at IS NOT NULL AND submitted_at IS NOT NULL AND deadline_at IS NOT NULL AND effective_at IS NOT NULL AND end_at>start_at AND submitted_at<=effective_at AND effective_at<deadline_at AND applicant_account_id<>initial_reviewer_account_id AND applicant_account_id<>final_reviewer_account_id AND initial_reviewer_account_id<>final_reviewer_account_id)),
 CONSTRAINT ck_classroom_booking_hour CHECK(start_at IS NULL OR (MINUTE(start_at)=0 AND SECOND(start_at)=0 AND MICROSECOND(start_at)=0 AND MINUTE(end_at)=0 AND SECOND(end_at)=0 AND MICROSECOND(end_at)=0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='M2整教室时段来源及释放墓碑，不改个人预约';

SET @classroom_check_exists=(SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='operation_log' AND CONSTRAINT_NAME='ck_operation_log_action');
SET @classroom_check_sql=IF(@classroom_check_exists=1,'ALTER TABLE operation_log DROP CHECK `ck_operation_log_action`, ADD CONSTRAINT `ck_operation_log_action` CHECK (action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'',''DISABLE_STUDENT'',''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'',''REVOKE_VIOLATION'',''UPDATE_ROOM_RULES'',''MANAGE_ACCESS'',''UPDATE_SYSTEM_SETTINGS'',''RETRY_BOOKING_EMAIL'',''UPDATE_CLASSROOM_CONFIG''))','ALTER TABLE operation_log ADD CONSTRAINT `ck_operation_log_action` CHECK (action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'',''DISABLE_STUDENT'',''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'',''REVOKE_VIOLATION'',''UPDATE_ROOM_RULES'',''MANAGE_ACCESS'',''UPDATE_SYSTEM_SETTINGS'',''RETRY_BOOKING_EMAIL'',''UPDATE_CLASSROOM_CONFIG''))');
PREPARE classroom_check_statement FROM @classroom_check_sql;
EXECUTE classroom_check_statement;
DEALLOCATE PREPARE classroom_check_statement;

SET @classroom_check_exists=(SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='operation_log' AND CONSTRAINT_NAME='ck_operation_log_object');
SET @classroom_check_sql=IF(@classroom_check_exists=1,'ALTER TABLE operation_log DROP CHECK `ck_operation_log_object`, ADD CONSTRAINT `ck_operation_log_object` CHECK ((action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'') AND object_type = ''ACCOUNT'') OR (action_type = ''DISABLE_STUDENT'' AND object_type = ''STUDENT'') OR (action_type IN (''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'') AND object_type IN (''ROOM'',''SEAT'')) OR (action_type = ''REVOKE_VIOLATION'' AND object_type = ''VIOLATION'') OR (action_type = ''UPDATE_ROOM_RULES'' AND object_type = ''ROOM'') OR (action_type = ''MANAGE_ACCESS'' AND object_type IN (''ACCOUNT'',''MANAGEMENT_ROLE'')) OR (action_type = ''UPDATE_SYSTEM_SETTINGS'' AND object_type = ''SYSTEM_SETTINGS'') OR (action_type = ''RETRY_BOOKING_EMAIL'' AND object_type = ''MOCK_EMAIL'') OR (action_type = ''UPDATE_CLASSROOM_CONFIG'' AND object_type IN (''ACCOUNT'',''ROOM'')))','ALTER TABLE operation_log ADD CONSTRAINT `ck_operation_log_object` CHECK ((action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'') AND object_type = ''ACCOUNT'') OR (action_type = ''DISABLE_STUDENT'' AND object_type = ''STUDENT'') OR (action_type IN (''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'') AND object_type IN (''ROOM'',''SEAT'')) OR (action_type = ''REVOKE_VIOLATION'' AND object_type = ''VIOLATION'') OR (action_type = ''UPDATE_ROOM_RULES'' AND object_type = ''ROOM'') OR (action_type = ''MANAGE_ACCESS'' AND object_type IN (''ACCOUNT'',''MANAGEMENT_ROLE'')) OR (action_type = ''UPDATE_SYSTEM_SETTINGS'' AND object_type = ''SYSTEM_SETTINGS'') OR (action_type = ''RETRY_BOOKING_EMAIL'' AND object_type = ''MOCK_EMAIL'') OR (action_type = ''UPDATE_CLASSROOM_CONFIG'' AND object_type IN (''ACCOUNT'',''ROOM'')))');
PREPARE classroom_check_statement FROM @classroom_check_sql;
EXECUTE classroom_check_statement;
DEALLOCATE PREPARE classroom_check_statement;
