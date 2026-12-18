CREATE TABLE IF NOT EXISTS user_module_access (
    user_id BIGINT UNSIGNED NOT NULL,
    module_key VARCHAR(32) NOT NULL,
    PRIMARY KEY (user_id, module_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO user_module_access (user_id, module_key)
SELECT u.id, module_keys.module_key
FROM users u
CROSS JOIN (
    SELECT 'dashboard' AS module_key UNION ALL
    SELECT 'customers' UNION ALL
    SELECT 'loans' UNION ALL
    SELECT 'collections' UNION ALL
    SELECT 'goldLoans' UNION ALL
    SELECT 'dues' UNION ALL
    SELECT 'transactions' UNION ALL
    SELECT 'expenses' UNION ALL
    SELECT 'reports'
) AS module_keys
WHERE u.role = 'STAFF';
