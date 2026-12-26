-- M1 maintenance writeback source. Choose the target database before execution.
SET NAMES utf8mb4;
SET time_zone = '+00:00';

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
