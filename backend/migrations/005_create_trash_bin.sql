CREATE TABLE IF NOT EXISTS trash_bin (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    entity_type ENUM('CUSTOMER', 'LOAN') NOT NULL,
    original_id INT UNSIGNED NOT NULL,
    display_label VARCHAR(255) NOT NULL,
    record_data JSON NOT NULL,
    deleted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_by BIGINT UNSIGNED NULL,
    PRIMARY KEY (id),
    KEY idx_trash_bin_deleted_at (deleted_at),
    KEY idx_trash_bin_entity (entity_type, original_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
