-- Ensure record_code exists without replacing existing loan codes.

SET @column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'loans'
      AND COLUMN_NAME = 'record_code'
);

SET @migration_sql = IF(
    @column_exists = 0,
    'ALTER TABLE loans ADD COLUMN record_code VARCHAR(32) NULL',
    'SELECT 1'
);

PREPARE migration_stmt FROM @migration_sql;
EXECUTE migration_stmt;
DEALLOCATE PREPARE migration_stmt;