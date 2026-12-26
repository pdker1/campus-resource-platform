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
