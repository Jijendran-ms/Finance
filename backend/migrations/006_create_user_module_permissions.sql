CREATE TABLE IF NOT EXISTS user_module_permissions (
    user_id BIGINT UNSIGNED NOT NULL,
    module_key VARCHAR(32) NOT NULL,
    action_key ENUM('view', 'edit', 'share', 'delete') NOT NULL,
    PRIMARY KEY (user_id, module_key, action_key),
    KEY idx_user_module_permissions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO user_module_permissions (user_id, module_key, action_key)
SELECT access.user_id, access.module_key, actions.action_key
FROM user_module_access AS access
CROSS JOIN (
    SELECT 'view' AS action_key UNION ALL
    SELECT 'edit' UNION ALL
    SELECT 'share' UNION ALL
    SELECT 'delete'
) AS actions;
