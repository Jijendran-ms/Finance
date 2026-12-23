CREATE TABLE IF NOT EXISTS loan_approval_decisions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    loan_id INT UNSIGNED NOT NULL,
    decision ENUM('APPROVED', 'REJECTED') NOT NULL,
    remarks VARCHAR(500) NULL,
    decided_by INT UNSIGNED NOT NULL,
    decided_by_name VARCHAR(150) NOT NULL,
    decided_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_approval_loan_id (loan_id),
    KEY idx_approval_decision (decision),
    KEY idx_approval_decided_by (decided_by),
    CONSTRAINT fk_approval_loan
        FOREIGN KEY (loan_id) REFERENCES loans(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT fk_approval_user
        FOREIGN KEY (decided_by) REFERENCES users(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,
    CONSTRAINT chk_approval_rejection_remarks
        CHECK (
            decision <> 'REJECTED'
            OR (
                remarks IS NOT NULL
                AND CHAR_LENGTH(TRIM(remarks)) > 0
            )
        )
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
