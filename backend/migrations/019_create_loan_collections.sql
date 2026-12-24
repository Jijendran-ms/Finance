CREATE TABLE loan_collections (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    installment_id BIGINT UNSIGNED NOT NULL,
    request_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,

    amount_received DECIMAL(18,2) NOT NULL,
    principal_received DECIMAL(15,2) NOT NULL,
    interest_received DECIMAL(18,2) NOT NULL,
    allocation_policy ENUM('FULL_INSTALLMENT','INTEREST_FIRST','PRINCIPAL_FIRST') NOT NULL,

    receipt_date DATE NOT NULL,
    payment_mode ENUM('CASH','BANK_TRANSFER','UPI','CHEQUE') NOT NULL,
    transaction_reference VARCHAR(120) NULL,
    remarks VARCHAR(500) NULL,

    received_by INT UNSIGNED NOT NULL,
    received_by_name VARCHAR(150) NOT NULL,
    recorded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uq_collection_request_key (request_key),
    UNIQUE KEY uq_collection_payment_reference (payment_mode, transaction_reference),
    KEY idx_collection_installment (installment_id, id),
    KEY idx_collection_receipt_date (receipt_date, id),
    KEY idx_collection_user (received_by),

    CONSTRAINT fk_collection_installment
        FOREIGN KEY (installment_id)
        REFERENCES loan_repayment_installments(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,

    CONSTRAINT fk_collection_user
        FOREIGN KEY (received_by)
        REFERENCES users(id)
        ON UPDATE RESTRICT ON DELETE RESTRICT,

    CONSTRAINT chk_collection_split
        CHECK (
            amount_received > 0
            AND principal_received >= 0
            AND interest_received >= 0
            AND amount_received = principal_received + interest_received
        ),

    CONSTRAINT chk_collection_reference
        CHECK (
            (payment_mode = 'CASH' AND transaction_reference IS NULL)
            OR
            (payment_mode <> 'CASH' AND transaction_reference IS NOT NULL
                AND CHAR_LENGTH(TRIM(transaction_reference)) > 0)
        )

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
