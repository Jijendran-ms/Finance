CREATE TABLE IF NOT EXISTS loan_products (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,

    product_code VARCHAR(20) NOT NULL,
    product_name VARCHAR(100) NOT NULL,

    category ENUM('LOAN', 'GOLD')
        NOT NULL DEFAULT 'LOAN',

    description VARCHAR(255) NULL,

    min_amount DECIMAL(15,2) NULL,
    max_amount DECIMAL(15,2) NULL,

    interest_rate DECIMAL(9,4) NULL,

    interest_period ENUM(
        'DAILY', 'WEEKLY', 'MONTHLY', 'ANNUAL'
    ) NULL,

    interest_method ENUM(
        'FLAT', 'REDUCING_BALANCE'
    ) NULL,

    repayment_frequency ENUM(
        'DAILY', 'WEEKLY', 'MONTHLY', 'AT_MATURITY'
    ) NULL,

    min_tenure INT UNSIGNED NULL,
    max_tenure INT UNSIGNED NULL,

    tenure_unit ENUM(
        'DAYS', 'WEEKS', 'MONTHS'
    ) NULL,

    processing_fee_type ENUM(
        'FIXED', 'PERCENTAGE'
    ) NULL,

    processing_fee DECIMAL(15,2) NULL,

    status ENUM('DRAFT', 'ACTIVE', 'INACTIVE')
        NOT NULL DEFAULT 'DRAFT',

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_product_code (product_code),
    UNIQUE KEY uq_product_name (product_name),

    CONSTRAINT chk_product_amount
        CHECK (min_amount >= 0 AND max_amount >= min_amount),

    CONSTRAINT chk_product_interest
        CHECK (interest_rate >= 0),

    CONSTRAINT chk_product_tenure
        CHECK (min_tenure >= 1 AND max_tenure >= min_tenure),

    CONSTRAINT chk_product_fee
        CHECK (processing_fee >= 0)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
