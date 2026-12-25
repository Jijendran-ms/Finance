CREATE TABLE IF NOT EXISTS expense_categories (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    category_name VARCHAR(100) NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE')
        NOT NULL DEFAULT 'ACTIVE',

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uq_expense_category (category_name)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;


INSERT INTO expense_categories (category_name)
VALUES
    ('Office Rent'),
    ('Employee Salary'),
    ('Electricity Charges'),
    ('Internet & Telephone'),
    ('Travel & Fuel'),
    ('Office Maintenance'),
    ('Stationery & Printing'),
    ('Bank Charges'),
    ('Marketing Expenses'),
    ('Legal & Professional Fees'),
    ('Software & IT Expenses'),
    ('Miscellaneous')
ON DUPLICATE KEY UPDATE
    category_name = expense_categories.category_name;


CREATE TABLE IF NOT EXISTS expenses (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    category_id INT UNSIGNED NOT NULL,

    expense_date DATE NOT NULL,

    amount DECIMAL(15,2) NOT NULL,

    payment_mode ENUM(
        'CASH',
        'UPI',
        'BANK_TRANSFER',
        'CHEQUE',
        'OTHER'
    ) NOT NULL,

    transaction_reference VARCHAR(150) DEFAULT NULL,

    description VARCHAR(500) NOT NULL,

    request_key CHAR(64) NOT NULL,

    request_hash CHAR(64) NOT NULL,

    recorded_by BIGINT UNSIGNED NOT NULL,

    recorded_by_name VARCHAR(150) NOT NULL,

    status ENUM('ACTIVE', 'CANCELLED')
        NOT NULL DEFAULT 'ACTIVE',

    cancelled_at DATETIME DEFAULT NULL,

    cancelled_by BIGINT UNSIGNED DEFAULT NULL,

    cancellation_reason VARCHAR(500) DEFAULT NULL,

    created_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMP NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_expense_request (
        recorded_by,
        request_key
    ),

    KEY idx_expense_date (expense_date),

    KEY idx_expense_category (category_id),

    KEY idx_expense_status_date (
        status,
        expense_date
    ),

    CONSTRAINT fk_expense_category
        FOREIGN KEY (category_id)
        REFERENCES expense_categories(id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_expense_amount
        CHECK (amount > 0)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
