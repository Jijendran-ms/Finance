ALTER TABLE customers
    ADD COLUMN onboarding_date DATE NULL AFTER occupation;

UPDATE customers
SET onboarding_date = DATE(created_at)
WHERE onboarding_date IS NULL;

ALTER TABLE customers
    MODIFY COLUMN onboarding_date DATE NOT NULL;
