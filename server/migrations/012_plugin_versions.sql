-- 插件生态：版本历史（每次发布新版本保留一份 zip + 更新说明）
CREATE TABLE IF NOT EXISTS mh_plugin_versions (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  plugin_id INT NOT NULL,
  version VARCHAR(40) NOT NULL,
  zip LONGBLOB NOT NULL,
  zip_size INT NOT NULL DEFAULT 0,
  changelog TEXT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_plugin_versions_plugin (plugin_id, created_at),
  CONSTRAINT fk_plugin_versions_plugin FOREIGN KEY (plugin_id) REFERENCES mh_plugins (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
