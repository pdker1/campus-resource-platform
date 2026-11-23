-- 复旦大学预约系统：数据库结构（已审核确认的设计基线，2026-11-02）
-- 目标：MySQL 8.0.37；CHECK 约束要求 MySQL 8.0.16 及以上。
-- 执行前选择一个空的目标数据库；本脚本不指定库名，不创建或清空数据库。
-- 不包含物理外键、触发器、业务种子资料或连接凭据。
-- 具体时刻统一保存 UTC；预约使用日期与开放小时按北京时间解释。
-- 2026-11-23：全局单笔上限默认4小时、可调1—24；连续及每日累计仍不限，保留整点、同日、开放及占用防重。
-- 密码采用 PBKDF2-HMAC-SHA256：600000 次迭代、每次设置独立生成 16 字节随机盐、派生 32 字节。
-- 算法、参数、盐及结果结构化编码至 password_hash，编码总长不超过 255 字符；不保存明文。
-- 本脚本仅定义结构；既定管理员与只读字典由独立脚本手动首次装载，学生、空间及座位样例另用独立脚本。
-- 初始化不预置预约、违约或处罚历史，不随启动或重启自动装载，不静默覆盖已有记录或重置已修改密码。
-- 恢复码由 Redis 原子核验及消费；密码、待改密、凭据版本和必要重置记录由应用在同一 MySQL 事务提交。
-- 每个 Token 独立绑定凭据版本；访问核验、旧登录失效与会话续接由应用处理，本脚本不创建会话或恢复码镜像表。
-- 到期补齐由应用按原节点顺序在当前命令事务之外独立提交，再另开创建事务重检；失败创建不回滚已提交补齐。
-- 上述跨存储及到期处理边界见 docs/design/03.数据库设计.md 第 8 章；DDL 不代表这些应用流程已实现。
-- 本阶段仅生成脚本，尚未在本地服务执行。
SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- 全局预约参数；GLOBAL初始行由base-data.sql或本轮增量迁移显式装载。
CREATE TABLE `reservation_policy` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `policy_key` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '唯一全局参数行 GLOBAL',
  `max_single_hours` TINYINT NOT NULL DEFAULT 4 COMMENT '新建单笔预约最多小时数，1—24整数',
  `version` BIGINT NOT NULL DEFAULT 0 COMMENT '并发更新版本，响应为十进制字符串',
  `updated_by` BIGINT NULL DEFAULT NULL COMMENT '最近修改的系统管理员账号，初始值为空，逻辑关联login_account',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '最近参数变更时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reservation_policy_key` (`policy_key`),
  CONSTRAINT `ck_reservation_policy_global` CHECK (policy_key = 'GLOBAL'),
  CONSTRAINT `ck_reservation_policy_hours` CHECK (max_single_hours BETWEEN 1 AND 24),
  CONSTRAINT `ck_reservation_policy_version` CHECK (version >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='全局单笔预约上限，不追溯已有预约';

-- 2026-11-23：M3来源维修写回，人工资源状态独立保存。
CREATE TABLE `room_maintenance_source` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `study_room_id` BIGINT NOT NULL COMMENT '维修影响的空间，逻辑关联 study_room.id',
  `work_order_id` VARCHAR(64) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'M3 稳定工单标识，禁止更换所属空间',
  `source_module` VARCHAR(8) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '已认证的来源模块 M3',
  `state` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'IN_REPAIR / ACCEPTED，验收为不可逆终态',
  `started_at` DATETIME(3) NULL DEFAULT NULL COMMENT 'M1 首次接受进入维修的业务时刻，UTC',
  `accepted_at` DATETIME(3) NULL DEFAULT NULL COMMENT 'M1 首次接受验收通过的业务时刻，UTC；先到验收保留墓碑',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '首次接收时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后状态变更时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_room_maintenance_work_order` (`work_order_id`),
  KEY `idx_room_maintenance_room_state` (`study_room_id`, `state`, `id`),
  CONSTRAINT `ck_room_maintenance_source` CHECK (source_module = 'M3'),
  CONSTRAINT `ck_room_maintenance_order` CHECK (CHAR_LENGTH(work_order_id) BETWEEN 1 AND 64),
  CONSTRAINT `ck_room_maintenance_state` CHECK (
    (state = 'IN_REPAIR' AND started_at IS NOT NULL AND accepted_at IS NULL)
    OR (state = 'ACCEPTED' AND accepted_at IS NOT NULL
        AND (started_at IS NULL OR accepted_at >= started_at))
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='M3维修来源及终态回执，独立于M1人工资源状态';

-- 登录账号（账号与学生资格）
CREATE TABLE `login_account` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `account_type` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '账号类型：STUDENT / ADMIN',
  `login_name` VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '登录名；学生为学号，类型内精确唯一',
  `email` VARCHAR(254) NOT NULL COMMENT '登记或绑定邮箱，不增加邮箱唯一规则',
  `password_hash` VARCHAR(255) NOT NULL COMMENT 'PBKDF2-HMAC-SHA256；600000 次；16 字节独立随机盐；32 字节派生结果；算法、参数、盐及结果结构化编码，不存明文',
  `must_change_password` TINYINT NOT NULL COMMENT '学生使用初始或人工重置密码后须改密；管理员为 0',
  `credential_version` BIGINT NOT NULL DEFAULT 0 COMMENT '持久凭据版本；改密、重置、资格停用时与业务同事务推进；每个 Token 独立绑定并与数据库核验',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_login_account_type_login` (`account_type`, `login_name`),
  CONSTRAINT `ck_login_account_type` CHECK (account_type IN ('STUDENT','ADMIN')),
  CONSTRAINT `ck_login_account_login_name` CHECK (CHAR_LENGTH(TRIM(login_name)) > 0),
  CONSTRAINT `ck_login_account_email` CHECK (CHAR_LENGTH(TRIM(email)) > 0),
  CONSTRAINT `ck_login_account_password_hash` CHECK (CHAR_LENGTH(TRIM(password_hash)) > 0),
  CONSTRAINT `ck_login_account_must_change` CHECK (must_change_password IN (0,1) AND (account_type = 'STUDENT' OR must_change_password = 0)),
  CONSTRAINT `ck_login_account_credential_version` CHECK (credential_version >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='登录账号';

-- 院系字典（自习资源 / 账号与学生资格）
CREATE TABLE `department` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `name` VARCHAR(100) NOT NULL COMMENT '预置院系名称',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_department_name` (`name`),
  CONSTRAINT `ck_department_name` CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='院系字典';

-- 校区字典（自习资源）
CREATE TABLE `campus` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `name` VARCHAR(100) NOT NULL COMMENT '预置校区名称',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_campus_name` (`name`),
  CONSTRAINT `ck_campus_name` CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='校区字典';

-- 楼宇字典（自习资源）
CREATE TABLE `building` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `campus_id` BIGINT NOT NULL COMMENT '所属校区',
  `name` VARCHAR(100) NOT NULL COMMENT '校区内楼宇名称',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_building_campus_name` (`campus_id`, `name`),
  CONSTRAINT `ck_building_name` CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='楼宇字典';

-- 楼层字典（自习资源）
CREATE TABLE `building_floor` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `building_id` BIGINT NOT NULL COMMENT '所属楼宇',
  `floor_label` VARCHAR(32) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '预置楼层标识，如 1F / 2F / 3F',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_building_floor_building_label` (`building_id`, `floor_label`),
  CONSTRAINT `ck_building_floor_label` CHECK (CHAR_LENGTH(TRIM(floor_label)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='楼层字典';

-- 学生资料（账号与学生资格）
CREATE TABLE `student_profile` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `account_id` BIGINT NOT NULL COMMENT '关联 STUDENT 类型登录账号',
  `name` VARCHAR(50) NOT NULL COMMENT '学生姓名',
  `department_id` BIGINT NOT NULL COMMENT '所属院系',
  `qualification_status` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'ENABLED' COMMENT 'ENABLED / DISABLED',
  `disabled_at` DATETIME(3) NULL DEFAULT NULL COMMENT '资格停用生效时刻，UTC',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_student_profile_account` (`account_id`),
  KEY `idx_student_profile_department_status` (`department_id`, `qualification_status`, `id`),
  CONSTRAINT `ck_student_profile_name` CHECK (CHAR_LENGTH(TRIM(name)) > 0),
  CONSTRAINT `ck_student_profile_qualification` CHECK (qualification_status IN ('ENABLED','DISABLED')),
  CONSTRAINT `ck_student_profile_disabled_shape` CHECK ((qualification_status = 'ENABLED' AND disabled_at IS NULL) OR (qualification_status = 'DISABLED' AND disabled_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='学生资料';

-- 自习空间（自习资源）
CREATE TABLE `study_room` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `name` VARCHAR(100) NOT NULL COMMENT '空间名称',
  `room_type` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'PUBLIC / DEPARTMENT',
  `building_floor_id` BIGINT NOT NULL COMMENT '公共及院系空间所属楼层，逻辑关联 building_floor.id',
  `department_id` BIGINT NULL DEFAULT NULL COMMENT '院系空间所属院系；公共空间为空',
  `location_description` VARCHAR(200) NOT NULL COMMENT '位置说明',
  `open_hour` TINYINT UNSIGNED NOT NULL COMMENT '北京时间每日开放整点，0—23',
  `close_hour` TINYINT UNSIGNED NOT NULL COMMENT '北京时间每日关闭整点，1—24',
  `resource_status` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'ENABLED' COMMENT 'ENABLED / DISABLED / ARCHIVED',
  `classroom_booking_enabled` TINYINT NOT NULL DEFAULT 0 COMMENT '系统管理员显式允许整室申请，既有资源默认关闭',
  `archived_at` DATETIME(3) NULL DEFAULT NULL COMMENT '永久注销时刻，UTC',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  KEY `idx_study_room_floor_status` (`building_floor_id`, `resource_status`, `id`),
  KEY `idx_study_room_department_status` (`department_id`, `resource_status`, `id`),
  CONSTRAINT `ck_study_room_classroom` CHECK (classroom_booking_enabled IN (0,1)),
  CONSTRAINT `ck_study_room_name` CHECK (CHAR_LENGTH(TRIM(name)) > 0),
  CONSTRAINT `ck_study_room_location` CHECK (CHAR_LENGTH(TRIM(location_description)) > 0),
  CONSTRAINT `ck_study_room_ownership` CHECK ((room_type = 'PUBLIC' AND department_id IS NULL) OR (room_type = 'DEPARTMENT' AND department_id IS NOT NULL)),
  CONSTRAINT `ck_study_room_hours` CHECK (open_hour BETWEEN 0 AND 23 AND close_hour BETWEEN 1 AND 24 AND open_hour < close_hour),
  CONSTRAINT `ck_study_room_resource_status` CHECK (resource_status IN ('ENABLED','DISABLED','ARCHIVED')),
  CONSTRAINT `ck_study_room_archived_shape` CHECK ((resource_status = 'ARCHIVED' AND archived_at IS NOT NULL) OR (resource_status IN ('ENABLED','DISABLED') AND archived_at IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='自习空间';

-- 座位（自习资源）
CREATE TABLE `seat` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `study_room_id` BIGINT NOT NULL COMMENT '所属空间',
  `seat_code` VARCHAR(20) COLLATE utf8mb4_0900_bin NOT NULL COMMENT '空间内座位号，精确区分大小写',
  `row_no` INT UNSIGNED NOT NULL COMMENT '座位图行号，正整数',
  `column_no` INT UNSIGNED NOT NULL COMMENT '座位图列号，正整数',
  `has_power` TINYINT NOT NULL COMMENT '有插座为 1，无插座为 0',
  `resource_status` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'ENABLED' COMMENT 'ENABLED / DISABLED / ARCHIVED',
  `archived_at` DATETIME(3) NULL DEFAULT NULL COMMENT '座位注销时刻，UTC',
  `live_unique_key` TINYINT GENERATED ALWAYS AS (CASE WHEN resource_status = 'ARCHIVED' THEN NULL ELSE 1 END) VIRTUAL COMMENT '未注销为 1，已注销为 NULL；唯一索引辅助列',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_seat_live_code` (`study_room_id`, `seat_code`, `live_unique_key`),
  UNIQUE KEY `uk_seat_live_position` (`study_room_id`, `row_no`, `column_no`, `live_unique_key`),
  KEY `idx_seat_room_status_power` (`study_room_id`, `resource_status`, `has_power`, `id`),
  CONSTRAINT `ck_seat_code` CHECK (CHAR_LENGTH(TRIM(seat_code)) > 0),
  CONSTRAINT `ck_seat_position` CHECK (row_no > 0 AND column_no > 0),
  CONSTRAINT `ck_seat_power` CHECK (has_power IN (0,1)),
  CONSTRAINT `ck_seat_resource_status` CHECK (resource_status IN ('ENABLED','DISABLED','ARCHIVED')),
  CONSTRAINT `ck_seat_archived_shape` CHECK ((resource_status = 'ARCHIVED' AND archived_at IS NOT NULL) OR (resource_status IN ('ENABLED','DISABLED') AND archived_at IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='座位';

-- 预约与履约记录（预约与履约）
CREATE TABLE `reservation` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `student_id` BIGINT NOT NULL COMMENT '预约学生',
  `study_room_id` BIGINT NOT NULL COMMENT '预约空间，必须与座位所属空间一致',
  `seat_id` BIGINT NOT NULL COMMENT '具体座位内部 ID',
  `usage_date` DATE NOT NULL COMMENT '北京时间使用自然日',
  `start_at` DATETIME(3) NOT NULL COMMENT '预约开始时刻，UTC，整点',
  `end_at` DATETIME(3) NOT NULL COMMENT '预约结束时刻，UTC，整点',
  `status` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'RESERVED' COMMENT 'RESERVED / SIGNED / COMPLETED / CANCELLED',
  `signed_at` DATETIME(3) NULL DEFAULT NULL COMMENT '实际成功签到或自动延续的业务时刻，UTC',
  `sign_in_source` VARCHAR(16) COLLATE utf8mb4_0900_bin NULL DEFAULT NULL COMMENT 'MANUAL / AUTO；未签到为空',
  `cancelled_at` DATETIME(3) NULL DEFAULT NULL COMMENT '取消与释放的业务生效时刻，UTC；超时使用原截止',
  `cancel_reason` VARCHAR(32) COLLATE utf8mb4_0900_bin NULL DEFAULT NULL COMMENT 'STUDENT / NO_SHOW / RESOURCE_DISABLED / QUALIFICATION_DISABLED',
  `request_key_hash` BINARY(32) NOT NULL COMMENT '稳定创建请求标识的摘要，重试复用',
  `request_payload_hash` BINARY(32) NOT NULL COMMENT '创建请求有效内容摘要，用于识别同键不同内容',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reservation_student_request` (`student_id`, `request_key_hash`),
  KEY `idx_reservation_student_day_start` (`student_id`, `usage_date`, `start_at`, `id`),
  KEY `idx_reservation_seat_status_start` (`seat_id`, `status`, `start_at`, `id`),
  KEY `idx_reservation_room_day_status` (`study_room_id`, `usage_date`, `status`, `start_at`),
  KEY `idx_reservation_usage_date` (`usage_date`, `id`),
  KEY `idx_reservation_due_start` (`status`, `start_at`, `id`),
  KEY `idx_reservation_due_end` (`status`, `end_at`, `id`),
  CONSTRAINT `ck_reservation_status` CHECK (status IN ('RESERVED','SIGNED','COMPLETED','CANCELLED')),
  CONSTRAINT `ck_reservation_interval` CHECK (end_at > start_at),
  CONSTRAINT `ck_reservation_whole_hour` CHECK (MINUTE(start_at) = 0 AND SECOND(start_at) = 0 AND MICROSECOND(start_at) = 0 AND MINUTE(end_at) = 0 AND SECOND(end_at) = 0 AND MICROSECOND(end_at) = 0),
  CONSTRAINT `ck_reservation_business_day` CHECK (usage_date = DATE(DATE_ADD(start_at, INTERVAL 8 HOUR)) AND end_at <= DATE_SUB(DATE_ADD(CAST(usage_date AS DATETIME), INTERVAL 1 DAY), INTERVAL 8 HOUR)),
  CONSTRAINT `ck_reservation_sign_shape` CHECK ((signed_at IS NULL AND sign_in_source IS NULL) OR (signed_at IS NOT NULL AND sign_in_source IS NOT NULL AND sign_in_source IN ('MANUAL','AUTO'))),
  CONSTRAINT `ck_reservation_status_sign` CHECK ((status = 'RESERVED' AND signed_at IS NULL) OR (status IN ('SIGNED','COMPLETED') AND signed_at IS NOT NULL) OR status = 'CANCELLED'),
  CONSTRAINT `ck_reservation_cancel_shape` CHECK ((status = 'CANCELLED' AND cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL AND cancel_reason IN ('STUDENT','NO_SHOW','RESOURCE_DISABLED','QUALIFICATION_DISABLED')) OR (status <> 'CANCELLED' AND cancelled_at IS NULL AND cancel_reason IS NULL)),
  CONSTRAINT `ck_reservation_no_show_unsigned` CHECK (cancel_reason IS NULL OR cancel_reason <> 'NO_SHOW' OR signed_at IS NULL),
  CONSTRAINT `ck_reservation_sign_window` CHECK (signed_at IS NULL OR (signed_at >= DATE_SUB(start_at, INTERVAL 15 MINUTE) AND signed_at < DATE_ADD(start_at, INTERVAL 15 MINUTE))),
  CONSTRAINT `ck_reservation_auto_sign_time` CHECK (sign_in_source IS NULL OR sign_in_source <> 'AUTO' OR signed_at = start_at),
  CONSTRAINT `ck_reservation_cancel_time` CHECK (status <> 'CANCELLED' OR (cancelled_at < end_at AND (cancel_reason <> 'STUDENT' OR cancelled_at < start_at) AND (cancel_reason <> 'NO_SHOW' OR cancelled_at = DATE_ADD(start_at, INTERVAL 15 MINUTE)) AND (signed_at IS NULL OR cancelled_at >= signed_at)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='预约与履约记录';

-- 当前小时占用（预约与履约）
CREATE TABLE `reservation_slot` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `reservation_id` BIGINT NOT NULL COMMENT '占用所属预约',
  `student_id` BIGINT NOT NULL COMMENT '与预约学生一致',
  `seat_id` BIGINT NOT NULL COMMENT '与预约座位一致',
  `slot_start_at` DATETIME(3) NOT NULL COMMENT '占用小时开始时刻，UTC；覆盖其后一个小时',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reservation_slot_seat_hour` (`seat_id`, `slot_start_at`),
  UNIQUE KEY `uk_reservation_slot_student_hour` (`student_id`, `slot_start_at`),
  UNIQUE KEY `uk_reservation_slot_reservation_hour` (`reservation_id`, `slot_start_at`),
  CONSTRAINT `ck_reservation_slot_whole_hour` CHECK (MINUTE(slot_start_at) = 0 AND SECOND(slot_start_at) = 0 AND MICROSECOND(slot_start_at) = 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='当前小时占用';

-- 违约记录（违约与停约）
CREATE TABLE `violation_record` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `reservation_id` BIGINT NOT NULL COMMENT '未签到取消的原预约',
  `student_id` BIGINT NOT NULL COMMENT '与原预约学生一致',
  `occurred_at` DATETIME(3) NOT NULL COMMENT '原应触发的未签到截止时刻，UTC',
  `revoked_at` DATETIME(3) NULL DEFAULT NULL COMMENT '误判撤销时刻，UTC',
  `revoked_by_account_id` BIGINT NULL DEFAULT NULL COMMENT '撤销的管理员账号',
  `revocation_reason` VARCHAR(500) NULL DEFAULT NULL COMMENT '撤销原因，撤销时必填',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_violation_record_reservation` (`reservation_id`),
  KEY `idx_violation_record_student_time` (`student_id`, `occurred_at`, `id`),
  KEY `idx_violation_record_time` (`occurred_at`, `id`),
  CONSTRAINT `ck_violation_record_revoke_shape` CHECK ((revoked_at IS NULL AND revoked_by_account_id IS NULL AND revocation_reason IS NULL) OR (revoked_at IS NOT NULL AND revoked_by_account_id IS NOT NULL AND revocation_reason IS NOT NULL AND CHAR_LENGTH(TRIM(revocation_reason)) > 0 AND revoked_at >= occurred_at))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='违约记录';

-- 停约触发记录（违约与停约）
CREATE TABLE `reservation_suspension` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `student_id` BIGINT NOT NULL COMMENT '受限学生',
  `trigger_violation_id` BIGINT NOT NULL COMMENT '本次新增违约触发的处罚',
  `triggered_at` DATETIME(3) NOT NULL COMMENT '原触发时刻 T，UTC',
  `suspended_until` DATETIME(3) NOT NULL COMMENT '本次触发起完整 7 天的截止，UTC',
  `is_valid` TINYINT NOT NULL DEFAULT 1 COMMENT '依据重算后是否仍有效，不表示是否已到期',
  `invalidated_at` DATETIME(3) NULL DEFAULT NULL COMMENT '依据不足后判失效的时刻，UTC',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '最后更新时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_reservation_suspension_trigger` (`trigger_violation_id`),
  KEY `idx_reservation_suspension_student_until` (`student_id`, `is_valid`, `suspended_until`, `id`),
  CONSTRAINT `ck_reservation_suspension_duration` CHECK (suspended_until = DATE_ADD(triggered_at, INTERVAL 7 DAY)),
  CONSTRAINT `ck_reservation_suspension_validity` CHECK ((is_valid = 1 AND invalidated_at IS NULL) OR (is_valid = 0 AND invalidated_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='停约触发记录';

-- 停约原组成依据（违约与停约）
CREATE TABLE `suspension_basis` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `reservation_suspension_id` BIGINT NOT NULL COMMENT '原处罚记录',
  `violation_id` BIGINT NOT NULL COMMENT '触发时窗口内参与组成的违约',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_suspension_basis_suspension_violation` (`reservation_suspension_id`, `violation_id`),
  KEY `idx_suspension_basis_violation_suspension` (`violation_id`, `reservation_suspension_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='停约原组成依据';

-- 模拟邮件与发送记录（模拟邮件通知）
CREATE TABLE `mock_email` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `recipient_account_id` BIGINT NOT NULL COMMENT '收件账号',
  `recipient_email` VARCHAR(254) NOT NULL COMMENT '实际使用的登记或绑定邮箱',
  `reservation_id` BIGINT NULL DEFAULT NULL COMMENT '预约邮件关联；恢复邮件为空',
  `template_code` VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'BEFORE_REMINDER / UNSIGNED_REMINDER / NO_SHOW_CANCELLED / RESOURCE_CANCELLED / QUALIFICATION_CANCELLED / PASSWORD_RECOVERY',
  `subject` VARCHAR(200) NOT NULL COMMENT '受控模板标题',
  `body` TEXT NOT NULL COMMENT '模拟邮件正文；找回邮件按需求包含恢复码',
  `event_key` BINARY(32) NOT NULL COMMENT '稳定通知事件标识摘要，重试复用',
  `occurred_at` DATETIME(3) NOT NULL COMMENT '业务通知节点时刻，UTC；恢复为申请发送时刻',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_mock_email_event` (`event_key`),
  UNIQUE KEY `uk_mock_email_reservation_template` (`reservation_id`, `template_code`),
  KEY `idx_mock_email_time` (`occurred_at`, `id`),
  KEY `idx_mock_email_recipient_time` (`recipient_account_id`, `occurred_at`, `id`),
  CONSTRAINT `ck_mock_email_recipient` CHECK (CHAR_LENGTH(TRIM(recipient_email)) > 0),
  CONSTRAINT `ck_mock_email_subject` CHECK (CHAR_LENGTH(TRIM(subject)) > 0),
  CONSTRAINT `ck_mock_email_template` CHECK ((template_code = 'PASSWORD_RECOVERY' AND reservation_id IS NULL) OR (template_code IN ('BEFORE_REMINDER','UNSIGNED_REMINDER','NO_SHOW_CANCELLED','RESOURCE_CANCELLED','QUALIFICATION_CANCELLED') AND reservation_id IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='模拟邮件与发送记录';

-- 必要操作记录（管理操作记录）
CREATE TABLE `operation_log` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '自增主键',
  `operator_account_id` BIGINT NOT NULL COMMENT '管理员或经邮箱核验的账号本人',
  `operation_source` VARCHAR(24) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'ADMIN / EMAIL_SELF_SERVICE',
  `action_type` VARCHAR(40) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'ADMIN_RESET_PASSWORD / EMAIL_RESET_PASSWORD / DISABLE_STUDENT / DISABLE_RESOURCE / ARCHIVE_RESOURCE / REVOKE_VIOLATION / UPDATE_ROOM_RULES',
  `object_type` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL COMMENT 'ACCOUNT / STUDENT / ROOM / SEAT / VIOLATION',
  `object_id` BIGINT NOT NULL COMMENT '按 object_type 指向对应表的内部 ID',
  `object_label` VARCHAR(255) NOT NULL COMMENT '操作对象的可读标识，不存敏感内容',
  `reason` VARCHAR(500) NULL DEFAULT NULL COMMENT '人工重置、误判撤销必填，其余按原需求可空',
  `details` JSON NULL COMMENT '结构化安全详情；配置前后值或线下身份核验声明，不得保存密码、有效码或 Token',
  `result_status` VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'SUCCESS' COMMENT '当前只记录已提交成功的操作',
  `event_key` BINARY(32) NOT NULL COMMENT '稳定管理或自助重置事件标识摘要',
  `occurred_at` DATETIME(3) NOT NULL COMMENT '业务操作生效时刻，UTC',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '实际入库时刻，UTC',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_operation_log_event` (`event_key`),
  KEY `idx_operation_log_time` (`occurred_at`, `id`),
  KEY `idx_operation_log_object` (`object_type`, `object_id`, `occurred_at`),
  KEY `idx_operation_log_operator_time` (`operator_account_id`, `occurred_at`),
  CONSTRAINT `ck_operation_log_action` CHECK (action_type IN ('ADMIN_RESET_PASSWORD','EMAIL_RESET_PASSWORD','DISABLE_STUDENT','DISABLE_RESOURCE','ARCHIVE_RESOURCE','REVOKE_VIOLATION','UPDATE_ROOM_RULES','MANAGE_ACCESS','UPDATE_SYSTEM_SETTINGS','RETRY_BOOKING_EMAIL','UPDATE_CLASSROOM_CONFIG')),
  CONSTRAINT `ck_operation_log_source` CHECK ((action_type = 'EMAIL_RESET_PASSWORD' AND operation_source = 'EMAIL_SELF_SERVICE' AND object_type = 'ACCOUNT' AND object_id = operator_account_id) OR (action_type <> 'EMAIL_RESET_PASSWORD' AND operation_source = 'ADMIN')),
  CONSTRAINT `ck_operation_log_object` CHECK ((action_type IN ('ADMIN_RESET_PASSWORD','EMAIL_RESET_PASSWORD') AND object_type = 'ACCOUNT') OR (action_type = 'DISABLE_STUDENT' AND object_type = 'STUDENT') OR (action_type IN ('DISABLE_RESOURCE','ARCHIVE_RESOURCE') AND object_type IN ('ROOM','SEAT')) OR (action_type = 'REVOKE_VIOLATION' AND object_type = 'VIOLATION') OR (action_type = 'UPDATE_ROOM_RULES' AND object_type = 'ROOM') OR (action_type = 'MANAGE_ACCESS' AND object_type IN ('ACCOUNT','MANAGEMENT_ROLE')) OR (action_type = 'UPDATE_SYSTEM_SETTINGS' AND object_type = 'SYSTEM_SETTINGS') OR (action_type = 'RETRY_BOOKING_EMAIL' AND object_type = 'MOCK_EMAIL') OR (action_type = 'UPDATE_CLASSROOM_CONFIG' AND object_type IN ('ACCOUNT','ROOM'))),
  CONSTRAINT `ck_operation_log_object_id` CHECK (object_id > 0),
  CONSTRAINT `ck_operation_log_object_label` CHECK (CHAR_LENGTH(TRIM(object_label)) > 0),
  CONSTRAINT `ck_operation_log_reason` CHECK (action_type NOT IN ('ADMIN_RESET_PASSWORD','REVOKE_VIOLATION') OR (reason IS NOT NULL AND CHAR_LENGTH(TRIM(reason)) > 0)),
  CONSTRAINT `ck_operation_log_details` CHECK (details IS NULL OR JSON_TYPE(details) = 'OBJECT'),
  CONSTRAINT `ck_operation_log_result` CHECK (result_status = 'SUCCESS')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='必要操作记录';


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

-- Booking notifications only. Existing mock emails and recovery codes are not backfilled.
SET NAMES utf8mb4;
SET time_zone = '+00:00';
CREATE TABLE IF NOT EXISTS booking_email_delivery (
  id BIGINT NOT NULL AUTO_INCREMENT,
  mock_email_id BIGINT NOT NULL COMMENT 'Logical reference to the booking mock_email audit event',
  status VARCHAR(16) COLLATE utf8mb4_0900_bin NOT NULL DEFAULT 'PENDING',
  attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
  attempt_limit INT UNSIGNED NOT NULL DEFAULT 5,
  next_attempt_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  lease_token CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lease_until DATETIME(3) NULL,
  accepted_at DATETIME(3) NULL COMMENT 'SMTP server acceptance, not recipient read confirmation',
  last_error_code VARCHAR(40) NULL COMMENT 'Controlled code without SMTP response text or recipient data',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_booking_email_delivery_event (mock_email_id),
  KEY idx_booking_email_delivery_due (status,next_attempt_at,id),
  KEY idx_booking_email_delivery_lease (status,lease_until,id),
  CONSTRAINT ck_booking_email_delivery_status CHECK (status IN ('PENDING','SENDING','ACCEPTED','RETRY','FAILED','UNCERTAIN','SUPPRESSED')),
  CONSTRAINT ck_booking_email_delivery_limit CHECK (attempt_limit > 0),
  CONSTRAINT ck_booking_email_delivery_lease CHECK ((status='SENDING' AND lease_token IS NOT NULL AND lease_until IS NOT NULL) OR (status<>'SENDING' AND lease_token IS NULL AND lease_until IS NULL)),
  CONSTRAINT ck_booking_email_delivery_accepted CHECK ((status='ACCEPTED' AND accepted_at IS NOT NULL) OR (status<>'ACCEPTED' AND accepted_at IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Booking notification SMTP outbox';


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
