CREATE TABLE loan_repayment_schedules (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    loan_id INT UNSIGNED NOT NULL,

    disbursement_date DATE NOT NULL,
    first_due_date DATE NOT NULL,
    maturity_date DATE NOT NULL,
    installment_count INT UNSIGNED NOT NULL,

    principal_amount DECIMAL(15,2) NOT NULL,
    total_interest DECIMAL(18,2) NOT NULL,
    total_payable DECIMAL(18,2) NOT NULL,

    interest_method ENUM('FLAT','REDUCING_BALANCE') NOT NULL,
    repayment_frequency ENUM('DAILY','WEEKLY','MONTHLY','AT_MATURITY') NOT NULL,

    calculation_policy VARCHAR(64) NOT NULL,
    calculation_version SMALLINT UNSIGNED NOT NULL,

    terms_snapshot JSON NOT NULL,
    schedule_hash CHAR(64) NOT NULL,

    generated_by INT UNSIGNED NOT NULL,
    generated_by_name VARCHAR(150) NOT NULL,
    generated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uq_repayment_schedule_loan (loan_id),
    KEY idx_repayment_schedule_maturity (maturity_date),
    KEY idx_repayment_schedule_user (generated_by),

    CONSTRAINT fk_repayment_schedule_loan
        FOREIGN KEY (loan_id)
        REFERENCES loans(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT fk_repayment_schedule_disbursement
        FOREIGN KEY (loan_id)
        REFERENCES loan_disbursements(loan_id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT fk_repayment_schedule_user
        FOREIGN KEY (generated_by)
        REFERENCES users(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT chk_repayment_schedule_dates
        CHECK (
            first_due_date > disbursement_date
            AND maturity_date >= first_due_date
        ),

    CONSTRAINT chk_repayment_schedule_count
        CHECK (
            installment_count > 0
            AND calculation_version > 0
        ),

    CONSTRAINT chk_repayment_schedule_amounts
        CHECK (
            principal_amount > 0
            AND total_interest >= 0
            AND total_payable = principal_amount + total_interest
        )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
