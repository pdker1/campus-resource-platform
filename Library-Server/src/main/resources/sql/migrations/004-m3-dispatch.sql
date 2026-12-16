CREATE TABLE IF NOT EXISTS m3_technician (
    school_id VARCHAR(100) NOT NULL,
    user_id VARCHAR(100) NOT NULL,
    granted_by VARCHAR(100) NOT NULL,
    granted_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (school_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS m3_dispatch (
    dispatch_id CHAR(36) PRIMARY KEY,
    order_id CHAR(36) NOT NULL,
    technician_id VARCHAR(100) NOT NULL,
    assigned_by VARCHAR(100) NOT NULL,
    assigned_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    withdrawn_by VARCHAR(100),
    withdrawn_at TIMESTAMP(6) NULL,
    active_order CHAR(36) GENERATED ALWAYS AS (IF(withdrawn_at IS NULL, order_id, NULL)) STORED,
    UNIQUE KEY uq_m3_active (active_order),
    INDEX ix_m3_technician (technician_id, withdrawn_at),
    INDEX ix_m3_history (order_id, assigned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
