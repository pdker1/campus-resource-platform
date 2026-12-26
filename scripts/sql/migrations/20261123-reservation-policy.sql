-- 在已初始化的M1目标库显式执行；DDL独立提交，已有参数不覆盖。
SET NAMES utf8mb4;
SET time_zone = '+00:00';
CREATE TABLE IF NOT EXISTS `reservation_policy` (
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
INSERT INTO reservation_policy(policy_key,max_single_hours,version)
SELECT 'GLOBAL',4,0 WHERE NOT EXISTS (SELECT 1 FROM reservation_policy WHERE policy_key='GLOBAL');
