CREATE TABLE IF NOT EXISTS m1_room_restriction (
    source_module VARCHAR(16) NOT NULL,
    source_id VARCHAR(100) NOT NULL,
    room_id VARCHAR(100) NOT NULL,
    applied_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    released_at TIMESTAMP(6) NULL,
    PRIMARY KEY (source_module, source_id),
    INDEX ix_m1_room_hold (room_id, released_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
