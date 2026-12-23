CREATE TABLE loan_disbursements (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    loan_id INT UNSIGNED NOT NULL,

    approved_amount DECIMAL(15,2) NOT NULL,

    processing_fee_amount DECIMAL(15,2) NOT NULL DEFAULT 0.00,

    net_disbursement_amount DECIMAL(15,2) NOT NULL,

    disbursement_date DATE NOT NULL,

    payment_mode ENUM(
        'CASH',
        'BANK_TRANSFER',
        'UPI',
        'CHEQUE'
    ) NOT NULL,

    transaction_reference VARCHAR(120) NULL,

    remarks VARCHAR(500) NULL,

    disbursed_by INT UNSIGNED NOT NULL,

    disbursed_by_name VARCHAR(150) NOT NULL,

    recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_disbursement_loan_id (loan_id),

    KEY idx_disbursement_date (disbursement_date),

    KEY idx_disbursement_user (disbursed_by),

    CONSTRAINT fk_disbursement_loan
        FOREIGN KEY (loan_id)
        REFERENCES loans(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT fk_disbursement_decision
        FOREIGN KEY (loan_id)
        REFERENCES loan_approval_decisions(loan_id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT fk_disbursement_user
        FOREIGN KEY (disbursed_by)
        REFERENCES users(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT chk_disbursement_amounts
        CHECK (
            approved_amount > 0
            AND processing_fee_amount >= 0
            AND net_disbursement_amount > 0
            AND net_disbursement_amount =
                approved_amount - processing_fee_amount
        ),

    CONSTRAINT chk_disbursement_reference
        CHECK (
            payment_mode = 'CASH'
            OR (
                transaction_reference IS NOT NULL
                AND CHAR_LENGTH(TRIM(transaction_reference)) > 0
            )
        )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
