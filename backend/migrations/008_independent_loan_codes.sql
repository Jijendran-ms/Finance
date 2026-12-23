ALTER TABLE loans
    ADD COLUMN code_module ENUM('LOAN', 'GOLD') NULL;

UPDATE loans
SET code_module = IF(product = 'Gold Loan', 'GOLD', 'LOAN');

ALTER TABLE loans
    MODIFY code_module ENUM('LOAN', 'GOLD') NOT NULL;
