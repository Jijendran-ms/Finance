-- Run this in MySQL Workbench as a MySQL administrator.
-- This updates privileges for the existing finance_app accounts and does not
-- create users or change passwords.
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON sm_finance.*
    TO 'finance_app'@'127.0.0.1';

GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES ON sm_finance.*
    TO 'finance_app'@'localhost';

FLUSH PRIVILEGES;
