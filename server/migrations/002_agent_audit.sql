-- Agent 运行时审计与 usage 扩展（兼容新增列，旧数据保留）。
CREATE TABLE IF NOT EXISTS mh_agent_runs (
  run_id VARCHAR(64) NOT NULL PRIMARY KEY,
  user_id BIGINT NOT NULL,
  project_id VARCHAR(128) NULL,
  mode VARCHAR(16) NOT NULL DEFAULT 'execute',
  model VARCHAR(64) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  input_tokens INT NOT NULL DEFAULT 0,
  output_tokens INT NOT NULL DEFAULT 0,
  cache_read_tokens INT NOT NULL DEFAULT 0,
  cache_write_tokens INT NOT NULL DEFAULT 0,
  cost_usd DECIMAL(12,6) NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  error VARCHAR(512) NULL,
  KEY idx_agent_runs_user (user_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE mh_ai_usage ADD COLUMN run_id VARCHAR(64) NULL, ADD COLUMN turn_index INT NOT NULL DEFAULT 0, ADD COLUMN cache_read_tokens INT NOT NULL DEFAULT 0, ADD COLUMN cache_write_tokens INT NOT NULL DEFAULT 0, ADD COLUMN cost_usd DECIMAL(12,6) NOT NULL DEFAULT 0;

ALTER TABLE mh_ai_usage ADD UNIQUE KEY uniq_usage_run (user_id, run_id, turn_index);
