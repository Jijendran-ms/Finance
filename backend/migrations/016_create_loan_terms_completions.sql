CREATE TABLE loan_terms_completions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    loan_id INT UNSIGNED NOT NULL,

    previous_state JSON NOT NULL,
    completed_state JSON NOT NULL,
    verification_notes VARCHAR(500) NOT NULL,

    completed_by INT UNSIGNED NOT NULL,
    completed_by_name VARCHAR(150) NOT NULL,
    completed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uq_terms_completion_loan (loan_id),
    KEY idx_terms_completion_user (completed_by),

    CONSTRAINT fk_terms_completion_loan
        FOREIGN KEY (loan_id)
        REFERENCES loans(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT fk_terms_completion_user
        FOREIGN KEY (completed_by)
        REFERENCES users(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT chk_terms_completion_notes
        CHECK (CHAR_LENGTH(TRIM(verification_notes)) > 0)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
