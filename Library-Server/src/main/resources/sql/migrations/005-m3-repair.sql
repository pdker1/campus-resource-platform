SET @add_m3_phase = IF(
    EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE()
           AND table_name='m3_work_order' AND column_name='phase_no'),
    'SELECT 1',
    'ALTER TABLE m3_work_order ADD phase_no INT NOT NULL DEFAULT 0, ADD phase_at TIMESTAMP(6) NULL'
);
PREPARE m3_phase FROM @add_m3_phase;
EXECUTE m3_phase;
DEALLOCATE PREPARE m3_phase;

CREATE TABLE IF NOT EXISTS m3_repair_event (
    order_id CHAR(36) NOT NULL,
    phase_no INT NOT NULL,
    actor_id VARCHAR(100) NOT NULL,
    action_name VARCHAR(16) NOT NULL,
    note VARCHAR(500) NOT NULL,
    event_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (order_id, phase_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
