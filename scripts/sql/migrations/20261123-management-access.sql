-- Apply to an explicitly selected initialized M1 database; rerunnable and preserves accounts/data.
SET NAMES utf8mb4;
SET time_zone='+00:00';

-- Management grants use logical references only. No ADMIN fallback exists in application code.
CREATE TABLE IF NOT EXISTS management_role (
  id BIGINT NOT NULL AUTO_INCREMENT,
  code VARCHAR(48) COLLATE utf8mb4_0900_bin NOT NULL,
  name VARCHAR(50) NOT NULL,
  scope_type VARCHAR(20) COLLATE utf8mb4_0900_bin NOT NULL,
  builtin TINYINT NOT NULL DEFAULT 0,
  version BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY(id), UNIQUE KEY uk_management_role_code(code),
  CONSTRAINT ck_management_role_scope CHECK(scope_type IN ('ALL_ROOMS','ASSIGNED_ROOMS')),
  CONSTRAINT ck_management_role_builtin CHECK(builtin IN (0,1) AND (builtin=0 OR (code='SYSTEM_ADMIN' AND scope_type='ALL_ROOMS'))),
  CONSTRAINT ck_management_role_version CHECK(version>=0),
  CONSTRAINT ck_management_role_name CHECK(CHAR_LENGTH(TRIM(name))>0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理角色与按角色确定的教室范围';
CREATE TABLE IF NOT EXISTS management_role_permission (
  id BIGINT NOT NULL AUTO_INCREMENT,
  role_id BIGINT NOT NULL,
  permission_key VARCHAR(64) COLLATE utf8mb4_0900_bin NOT NULL,
  PRIMARY KEY(id), UNIQUE KEY uk_management_role_permission(role_id,permission_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='自定义角色的有限能力键';
CREATE TABLE IF NOT EXISTS management_account_role (
  id BIGINT NOT NULL AUTO_INCREMENT,
  account_id BIGINT NOT NULL,
  role_id BIGINT NOT NULL,
  PRIMARY KEY(id), UNIQUE KEY uk_management_account_role(account_id,role_id), KEY idx_management_account_role_role(role_id,account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='仅管理账号可分配角色，应用校验逻辑关联';
CREATE TABLE IF NOT EXISTS management_account_room (
  id BIGINT NOT NULL AUTO_INCREMENT,
  account_id BIGINT NOT NULL,
  room_id BIGINT NOT NULL,
  PRIMARY KEY(id), UNIQUE KEY uk_management_account_room(account_id,room_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='管理账号被分配的教室，按权限合并角色范围';

-- Each replacement is one atomic MySQL ALTER: a failed ADD retains the prior CHECK.
-- A missing CHECK from an interrupted older split-DDL migration is safely recreated.
SET @access_check_exists=(SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='operation_log' AND CONSTRAINT_NAME='ck_operation_log_action' AND CONSTRAINT_TYPE='CHECK');
SET @access_check_sql=IF(@access_check_exists=1,'ALTER TABLE operation_log DROP CHECK `ck_operation_log_action`, ADD CONSTRAINT `ck_operation_log_action` CHECK (action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'',''DISABLE_STUDENT'',''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'',''REVOKE_VIOLATION'',''UPDATE_ROOM_RULES'',''MANAGE_ACCESS'',''UPDATE_SYSTEM_SETTINGS'',''RETRY_BOOKING_EMAIL'',''UPDATE_CLASSROOM_CONFIG''))','ALTER TABLE operation_log ADD CONSTRAINT `ck_operation_log_action` CHECK (action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'',''DISABLE_STUDENT'',''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'',''REVOKE_VIOLATION'',''UPDATE_ROOM_RULES'',''MANAGE_ACCESS'',''UPDATE_SYSTEM_SETTINGS'',''RETRY_BOOKING_EMAIL'',''UPDATE_CLASSROOM_CONFIG''))');
PREPARE access_check_statement FROM @access_check_sql;
EXECUTE access_check_statement;
DEALLOCATE PREPARE access_check_statement;

SET @access_check_exists=(SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='operation_log' AND CONSTRAINT_NAME='ck_operation_log_object' AND CONSTRAINT_TYPE='CHECK');
SET @access_check_sql=IF(@access_check_exists=1,'ALTER TABLE operation_log DROP CHECK `ck_operation_log_object`, ADD CONSTRAINT `ck_operation_log_object` CHECK ((action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'') AND object_type = ''ACCOUNT'') OR (action_type = ''DISABLE_STUDENT'' AND object_type = ''STUDENT'') OR (action_type IN (''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'') AND object_type IN (''ROOM'',''SEAT'')) OR (action_type = ''REVOKE_VIOLATION'' AND object_type = ''VIOLATION'') OR (action_type = ''UPDATE_ROOM_RULES'' AND object_type = ''ROOM'') OR (action_type = ''MANAGE_ACCESS'' AND object_type IN (''ACCOUNT'',''MANAGEMENT_ROLE'')) OR (action_type = ''UPDATE_SYSTEM_SETTINGS'' AND object_type = ''SYSTEM_SETTINGS'') OR (action_type = ''RETRY_BOOKING_EMAIL'' AND object_type = ''MOCK_EMAIL'') OR (action_type = ''UPDATE_CLASSROOM_CONFIG'' AND object_type IN (''ACCOUNT'',''ROOM'')))','ALTER TABLE operation_log ADD CONSTRAINT `ck_operation_log_object` CHECK ((action_type IN (''ADMIN_RESET_PASSWORD'',''EMAIL_RESET_PASSWORD'') AND object_type = ''ACCOUNT'') OR (action_type = ''DISABLE_STUDENT'' AND object_type = ''STUDENT'') OR (action_type IN (''DISABLE_RESOURCE'',''ARCHIVE_RESOURCE'') AND object_type IN (''ROOM'',''SEAT'')) OR (action_type = ''REVOKE_VIOLATION'' AND object_type = ''VIOLATION'') OR (action_type = ''UPDATE_ROOM_RULES'' AND object_type = ''ROOM'') OR (action_type = ''MANAGE_ACCESS'' AND object_type IN (''ACCOUNT'',''MANAGEMENT_ROLE'')) OR (action_type = ''UPDATE_SYSTEM_SETTINGS'' AND object_type = ''SYSTEM_SETTINGS'') OR (action_type = ''RETRY_BOOKING_EMAIL'' AND object_type = ''MOCK_EMAIL'') OR (action_type = ''UPDATE_CLASSROOM_CONFIG'' AND object_type IN (''ACCOUNT'',''ROOM'')))');
PREPARE access_check_statement FROM @access_check_sql;
EXECUTE access_check_statement;
DEALLOCATE PREPARE access_check_statement;

-- Bootstrap existing ADMINs exactly once. Re-running must never restore a revoked grant.
START TRANSACTION;
SET @bootstrap_management = (SELECT COUNT(*)=0 FROM management_role WHERE code='SYSTEM_ADMIN');
INSERT IGNORE INTO management_role(code,name,scope_type,builtin) VALUES ('SYSTEM_ADMIN','系统管理员','ALL_ROOMS',1);
INSERT IGNORE INTO management_account_role(account_id,role_id)
SELECT a.id,r.id FROM login_account a CROSS JOIN management_role r
WHERE a.account_type='ADMIN' AND r.code='SYSTEM_ADMIN' AND @bootstrap_management;
COMMIT;
