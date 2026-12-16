-- M3-001: a report must not change seat maintenance or reservation state.
CREATE TABLE IF NOT EXISTS m3_work_order (
    order_id     CHAR(36) PRIMARY KEY,
    school_id    VARCHAR(100) NOT NULL,
    reporter_id  VARCHAR(100) NOT NULL,
    room_id      VARCHAR(100) NOT NULL,
    library_name VARCHAR(20) NOT NULL,
    room_name    VARCHAR(200) NOT NULL,
    description  VARCHAR(500) NOT NULL,
    status       VARCHAR(24) NOT NULL,
    created_at   TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX ix_m3_reporter (school_id, reporter_id, created_at, order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
