DELETE FROM user_module_permissions
WHERE action_key IN ('edit', 'share', 'delete');
