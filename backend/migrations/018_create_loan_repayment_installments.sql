CREATE TABLE loan_repayment_installments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    schedule_id BIGINT UNSIGNED NOT NULL,

    installment_no INT UNSIGNED NOT NULL,
    period_start_date DATE NOT NULL,
    due_date DATE NOT NULL,

    opening_principal DECIMAL(15,2) NOT NULL,
    principal_due DECIMAL(15,2) NOT NULL,
    interest_due DECIMAL(18,2) NOT NULL,
    total_due DECIMAL(18,2) NOT NULL,
    closing_principal DECIMAL(15,2) NOT NULL,

    PRIMARY KEY (id),
    UNIQUE KEY uq_repayment_installment_number (schedule_id, installment_no),
    UNIQUE KEY uq_repayment_installment_due (schedule_id, due_date),
    KEY idx_repayment_installment_due_date (due_date),

    CONSTRAINT fk_repayment_installment_schedule
        FOREIGN KEY (schedule_id)
        REFERENCES loan_repayment_schedules(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT,

    CONSTRAINT chk_repayment_installment_period
        CHECK (
            installment_no > 0
            AND due_date > period_start_date
        ),

    CONSTRAINT chk_repayment_installment_amounts
        CHECK (
            opening_principal >= 0
            AND principal_due >= 0
            AND interest_due >= 0
            AND closing_principal >= 0
            AND principal_due <= opening_principal
            AND total_due > 0
            AND total_due = principal_due + interest_due
            AND closing_principal = opening_principal - principal_due
        )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
