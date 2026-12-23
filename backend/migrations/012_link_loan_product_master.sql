ALTER TABLE loans
    ADD COLUMN loan_product_id INT UNSIGNED NULL,
    ADD COLUMN loan_tenure INT UNSIGNED NULL,
    ADD COLUMN loan_tenure_unit ENUM(
        'DAYS',
        'WEEKS',
        'MONTHS'
    ) NULL,
    ADD COLUMN loan_terms JSON NULL,
    ADD KEY idx_loans_product_id (loan_product_id),
    ADD CONSTRAINT fk_loans_product_master
        FOREIGN KEY (loan_product_id)
        REFERENCES loan_products(id)
        ON UPDATE RESTRICT
        ON DELETE RESTRICT;
